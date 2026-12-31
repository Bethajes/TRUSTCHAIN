// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";
import {ProtocolAccess} from "./ProtocolAccess.sol";
import {TermsLib} from "./TermsLib.sol";
import {Milestone, MilestoneStatus, Terms, EscrowStatus} from "./Types.sol";
import {
    IRoleManager,
    IPaymentTokenRegistry,
    IFeeManager,
    ITradeAgreement,
    ITradeEscrow
} from "./interfaces/IProtocol.sol";

/// @title TradeAgreement
/// @notice Registers terms signed by both parties and records milestone attestations.
/// @dev An attestation proves who said what and when. It does not prove that the physical claim is true.
contract TradeAgreement is ProtocolAccess, EIP712, Nonces, ITradeAgreement {
    using TermsLib for Terms;

    bytes32 public constant ATTESTATION_TYPEHASH = keccak256(
        "MilestoneAttestation(bytes32 agreementId,uint256 index,bool passed,bytes32 evidenceHash,uint256 nonce,uint256 deadline)"
    );
    uint256 public constant MAX_MILESTONES = 16;
    uint32 public constant MAX_CHALLENGE_PERIOD = 7 days;
    /// @dev Bounds how long funds can stay locked under any signed agreement.
    uint64 public constant MAX_DURATION = 730 days;

    IPaymentTokenRegistry public immutable tokens;
    IFeeManager public immutable fees;
    ITradeEscrow public immutable escrow;

    mapping(bytes32 id => Agreement) private _agreements;
    mapping(bytes32 id => mapping(uint256 index => MilestoneState)) private _milestones;
    mapping(bytes32 id => mapping(address signer => bool)) public termsRevoked;

    event AgreementCreated(
        bytes32 indexed id,
        address indexed buyer,
        address indexed supplier,
        address token,
        uint128 totalAmount,
        uint16 feeBps,
        uint64 fundingDeadline,
        uint64 finalDeadline,
        bytes32 documentHash,
        Milestone[] milestones
    );
    event TermsRevoked(bytes32 indexed id, address indexed signer);
    event MilestoneAttested(
        bytes32 indexed id, uint256 indexed index, address indexed attestor, bool passed, bytes32 evidenceHash
    );

    error InvalidTerms(string reason);
    error AgreementExists();
    error UnknownAgreement();
    error SignatureExpired();
    error InvalidSignature(address signer);
    error TermsWereRevoked(address signer);
    error NotAttestor();
    error MilestoneOutOfOrder(uint256 expected);
    error MilestoneDeadlinePassed();
    error EscrowNotActive();
    error EvidenceRequired();

    constructor(IRoleManager roles_, IPaymentTokenRegistry tokens_, IFeeManager fees_, ITradeEscrow escrow_)
        ProtocolAccess(roles_)
        EIP712("TrustChain", "1")
    {
        if (address(tokens_) == address(0) || address(fees_) == address(0) || address(escrow_) == address(0)) {
            revert ZeroAddress();
        }
        tokens = tokens_;
        fees = fees_;
        escrow = escrow_;
    }

    // ---------------------------------------------------------------- creation

    /// @notice Registers terms. Anyone may submit; authority comes only from the two signatures.
    /// @dev The id is the terms' struct hash, so the same signed terms can never be registered twice.
    function createAgreement(Terms calldata terms, bytes calldata buyerSig, bytes calldata supplierSig)
        external
        whenNotPaused
        returns (bytes32 id)
    {
        id = terms.hash();
        if (_agreements[id].buyer != address(0)) revert AgreementExists();
        if (block.timestamp > terms.signatureDeadline) revert SignatureExpired();
        uint64 finalDeadline = _validate(terms);

        bytes32 digest = _hashTypedDataV4(id);
        _checkSigner(id, digest, terms.buyer, buyerSig);
        _checkSigner(id, digest, terms.supplier, supplierSig);

        Agreement storage a = _agreements[id];
        a.buyer = terms.buyer;
        a.supplier = terms.supplier;
        a.token = terms.token;
        a.arbitrator = terms.arbitrator;
        a.totalAmount = terms.totalAmount;
        a.feeBps = terms.feeBps;
        a.challengePeriod = terms.challengePeriod;
        a.fundingDeadline = terms.fundingDeadline;
        a.finalDeadline = finalDeadline;
        a.milestoneCount = uint8(terms.milestones.length);
        a.documentHash = terms.documentHash;
        for (uint256 i; i < terms.milestones.length; ++i) {
            _milestones[id][i].terms = terms.milestones[i];
        }

        _emitCreated(id, terms, finalDeadline);
    }

    function _emitCreated(bytes32 id, Terms calldata terms, uint64 finalDeadline) private {
        emit AgreementCreated(
            id,
            terms.buyer,
            terms.supplier,
            terms.token,
            terms.totalAmount,
            terms.feeBps,
            terms.fundingDeadline,
            finalDeadline,
            terms.documentHash,
            terms.milestones
        );
    }

    /// @notice Withdraws the caller's signature on terms that have not been registered yet.
    function revokeTerms(bytes32 id) external {
        termsRevoked[id][msg.sender] = true;
        emit TermsRevoked(id, msg.sender);
    }

    function _checkSigner(bytes32 id, bytes32 digest, address signer, bytes calldata sig) private view {
        if (termsRevoked[id][signer]) revert TermsWereRevoked(signer);
        if (!SignatureChecker.isValidSignatureNow(signer, digest, sig)) revert InvalidSignature(signer);
    }

    function _validate(Terms calldata t) private view returns (uint64 finalDeadline) {
        if (t.buyer == address(0) || t.supplier == address(0)) revert InvalidTerms("party");
        if (t.buyer == t.supplier) revert InvalidTerms("same party");
        if (t.arbitrator == t.buyer || t.arbitrator == t.supplier) revert InvalidTerms("arbitrator");
        if (!tokens.isSupported(t.token)) revert InvalidTerms("token");
        if (t.feeBps != fees.feeBps()) revert InvalidTerms("fee");
        if (t.challengePeriod > MAX_CHALLENGE_PERIOD) revert InvalidTerms("challenge period");
        if (t.fundingDeadline < block.timestamp) revert InvalidTerms("funding deadline");
        uint256 n = t.milestones.length;
        if (n == 0 || n > MAX_MILESTONES) revert InvalidTerms("milestone count");

        uint256 sum;
        uint64 previous = t.fundingDeadline;
        for (uint256 i; i < n; ++i) {
            Milestone calldata m = t.milestones[i];
            if (m.attestor == address(0)) revert InvalidTerms("attestor");
            // A supplier may log progress but can never unlock its own payment.
            if (m.attestor == t.supplier && m.amount != 0) revert InvalidTerms("self-attested payment");
            if (m.deadline < previous) revert InvalidTerms("milestone deadline");
            previous = m.deadline;
            sum += m.amount;
        }
        if (previous > block.timestamp + MAX_DURATION) revert InvalidTerms("duration");
        if (t.milestones[n - 1].amount == 0) revert InvalidTerms("last milestone unpaid");
        if (sum != t.totalAmount) revert InvalidTerms("amount sum");
        return previous;
    }

    // ------------------------------------------------------------- attestation

    /// @notice Passes or fails the next milestone. A failed milestone can be passed later, before its deadline.
    function attestMilestone(bytes32 id, uint256 index, bool passed, bytes32 evidenceHash) external {
        _attest(id, index, msg.sender, passed, evidenceHash);
    }

    /// @notice Same as {attestMilestone}, authorised by the attestor's EIP-712 signature so a relayer can pay gas.
    function attestMilestoneBySig(
        bytes32 id,
        uint256 index,
        address attestor,
        bool passed,
        bytes32 evidenceHash,
        uint256 deadline,
        bytes calldata signature
    ) external {
        if (block.timestamp > deadline) revert SignatureExpired();
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(ATTESTATION_TYPEHASH, id, index, passed, evidenceHash, _useNonce(attestor), deadline))
        );
        if (!SignatureChecker.isValidSignatureNow(attestor, digest, signature)) revert InvalidSignature(attestor);
        _attest(id, index, attestor, passed, evidenceHash);
    }

    function _attest(bytes32 id, uint256 index, address attestor, bool passed, bytes32 evidenceHash) private {
        Agreement storage a = _agreements[id];
        if (a.buyer == address(0)) revert UnknownAgreement();
        if (escrow.statusOf(id) != EscrowStatus.Active) revert EscrowNotActive();
        if (index != a.nextMilestone || index >= a.milestoneCount) revert MilestoneOutOfOrder(a.nextMilestone);

        MilestoneState storage m = _milestones[id][index];
        if (m.terms.attestor != attestor) revert NotAttestor();
        // Third-party attestors must still be accredited when they attest.
        if (attestor != a.buyer && attestor != a.supplier) _requireRole(roles.VERIFIER_ROLE(), attestor);
        if (block.timestamp > m.terms.deadline) revert MilestoneDeadlinePassed();
        if (evidenceHash == bytes32(0)) revert EvidenceRequired();

        m.status = passed ? MilestoneStatus.Passed : MilestoneStatus.Failed;
        m.attestedAt = uint64(block.timestamp);
        m.attestedBy = attestor;
        m.evidenceHash = evidenceHash;
        if (passed) {
            a.nextMilestone = uint8(index + 1);
            a.failedAt = 0;
        } else if (a.failedAt == 0) {
            // Keep the first failure time so repeated failures cannot postpone the buyer's refund.
            a.failedAt = uint64(block.timestamp);
        }
        emit MilestoneAttested(id, index, attestor, passed, evidenceHash);
    }

    // ------------------------------------------------------------------- views

    function getAgreement(bytes32 id) external view returns (Agreement memory) {
        return _agreements[id];
    }

    function getMilestone(bytes32 id, uint256 index) external view returns (MilestoneState memory) {
        return _milestones[id][index];
    }

    function parties(bytes32 id) external view returns (address buyer, address supplier) {
        Agreement storage a = _agreements[id];
        return (a.buyer, a.supplier);
    }

    function hashTerms(Terms calldata terms) external pure returns (bytes32) {
        return terms.hash();
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }
}
