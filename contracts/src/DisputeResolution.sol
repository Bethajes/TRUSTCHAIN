// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ProtocolAccess} from "./ProtocolAccess.sol";
import {EscrowStatus} from "./Types.sol";
import {IRoleManager, ITradeAgreement, ITradeEscrow} from "./interfaces/IProtocol.sol";

/// @title DisputeResolution
/// @notice Two-round arbitration over the funds still locked in an escrow.
/// @dev Limits on arbitrator and admin abuse: a decision can only split funds between the two parties, the first
///      decision can be appealed once to a different arbitrator, an active arbitrator cannot be swapped out, and
///      a stalled dispute can be settled by anyone according to the milestones already passed.
contract DisputeResolution is ProtocolAccess {
    enum DisputeStatus {
        None,
        Open,
        Decided,
        Executed
    }

    struct Dispute {
        address openedBy;
        uint64 roundStartedAt;
        DisputeStatus status;
        uint8 round;
        address arbitrator;
        uint64 assignedAt;
        uint16 supplierBps;
        address firstArbitrator;
        uint64 decidedAt;
        bytes32 decisionHash;
    }

    uint64 public constant APPEAL_WINDOW = 3 days;
    uint64 public constant ARBITRATOR_TIMEOUT = 14 days;
    uint64 public constant DISPUTE_TIMEOUT = 60 days;
    uint16 private constant BPS = 10_000;

    ITradeAgreement public immutable agreements;
    ITradeEscrow public immutable escrow;

    mapping(bytes32 id => Dispute) private _disputes;

    event DisputeOpened(bytes32 indexed id, address indexed openedBy, bytes32 evidenceHash, string evidenceURI);
    event EvidenceSubmitted(bytes32 indexed id, address indexed party, bytes32 evidenceHash, string evidenceURI);
    event ArbitratorAssigned(bytes32 indexed id, address indexed arbitrator, uint8 round);
    event DisputeDecided(
        bytes32 indexed id, address indexed arbitrator, uint8 round, uint16 supplierBps, bytes32 decisionHash
    );
    event DisputeAppealed(bytes32 indexed id, address indexed by);
    event DisputeExecuted(bytes32 indexed id, uint16 supplierBps);
    event DisputeTimedOut(bytes32 indexed id);

    error NotParty();
    error NotAssignedArbitrator();
    error InvalidDisputeStatus(DisputeStatus current);
    error IneligibleArbitrator();
    error ArbitratorStillActive();
    error InvalidDecision();
    error AppealWindowOpen(uint256 until);
    error AppealUnavailable();
    error TimeoutNotReached(uint256 at);
    error EvidenceRequired();
    error EscrowNotDisputed();

    constructor(IRoleManager roles_, ITradeAgreement agreements_, ITradeEscrow escrow_) ProtocolAccess(roles_) {
        if (address(agreements_) == address(0) || address(escrow_) == address(0)) revert ZeroAddress();
        agreements = agreements_;
        escrow = escrow_;
    }

    /// @notice Freezes the escrow. The arbitrator named in the signed terms, if still accredited, is assigned at once.
    function openDispute(bytes32 id, bytes32 evidenceHash, string calldata evidenceURI) external {
        _requireParty(id, msg.sender);
        if (evidenceHash == bytes32(0)) revert EvidenceRequired();
        Dispute storage d = _disputes[id];
        if (d.status != DisputeStatus.None) revert InvalidDisputeStatus(d.status);
        d.openedBy = msg.sender;
        d.roundStartedAt = uint64(block.timestamp);
        d.status = DisputeStatus.Open;
        d.round = 1;
        emit DisputeOpened(id, msg.sender, evidenceHash, evidenceURI);

        address agreed = agreements.getAgreement(id).arbitrator;
        if (agreed != address(0) && roles.hasRole(roles.ARBITRATOR_ROLE(), agreed)) _assign(id, d, agreed);
        escrow.lockForDispute(id);
    }

    function submitEvidence(bytes32 id, bytes32 evidenceHash, string calldata evidenceURI) external {
        _requireParty(id, msg.sender);
        if (evidenceHash == bytes32(0)) revert EvidenceRequired();
        _requireStatus(id, DisputeStatus.Open);
        emit EvidenceSubmitted(id, msg.sender, evidenceHash, evidenceURI);
    }

    /// @notice Assigns an arbitrator if none is active: never assigned, timed out, or no longer accredited.
    function assignArbitrator(bytes32 id, address arbitrator) external onlyProtocolRole(roles.DISPUTE_MANAGER_ROLE()) {
        Dispute storage d = _requireStatus(id, DisputeStatus.Open);
        if (
            d.arbitrator != address(0) && block.timestamp <= uint256(d.assignedAt) + ARBITRATOR_TIMEOUT
                && roles.hasRole(roles.ARBITRATOR_ROLE(), d.arbitrator)
        ) revert ArbitratorStillActive();
        (address buyer, address supplier) = agreements.parties(id);
        if (
            arbitrator == buyer || arbitrator == supplier || arbitrator == d.firstArbitrator
                || !roles.hasRole(roles.ARBITRATOR_ROLE(), arbitrator)
        ) revert IneligibleArbitrator();
        _assign(id, d, arbitrator);
    }

    function decide(bytes32 id, uint16 supplierBps, bytes32 decisionHash) external {
        Dispute storage d = _requireStatus(id, DisputeStatus.Open);
        if (msg.sender != d.arbitrator) revert NotAssignedArbitrator();
        _requireRole(roles.ARBITRATOR_ROLE(), msg.sender);
        if (supplierBps > BPS || decisionHash == bytes32(0)) revert InvalidDecision();
        d.status = DisputeStatus.Decided;
        d.supplierBps = supplierBps;
        d.decisionHash = decisionHash;
        d.decidedAt = uint64(block.timestamp);
        emit DisputeDecided(id, msg.sender, d.round, supplierBps, decisionHash);
    }

    /// @notice Sends a first-round decision to a different arbitrator, whose decision is final.
    function appeal(bytes32 id) external {
        _requireParty(id, msg.sender);
        Dispute storage d = _requireStatus(id, DisputeStatus.Decided);
        if (d.round != 1 || block.timestamp > uint256(d.decidedAt) + APPEAL_WINDOW) revert AppealUnavailable();
        d.firstArbitrator = d.arbitrator;
        d.arbitrator = address(0);
        d.assignedAt = 0;
        d.round = 2;
        d.roundStartedAt = uint64(block.timestamp);
        d.status = DisputeStatus.Open;
        emit DisputeAppealed(id, msg.sender);
    }

    /// @notice Carries out a decision that can no longer be appealed. Anyone may call.
    function execute(bytes32 id) external {
        Dispute storage d = _requireStatus(id, DisputeStatus.Decided);
        if (d.round == 1) {
            uint256 until = uint256(d.decidedAt) + APPEAL_WINDOW;
            if (block.timestamp <= until) revert AppealWindowOpen(until);
        }
        d.status = DisputeStatus.Executed;
        emit DisputeExecuted(id, d.supplierBps);
        escrow.settleDispute(id, d.supplierBps);
    }

    /// @notice Unblocks funds when a round has had no decision for {DISPUTE_TIMEOUT}. Anyone may call.
    function resolveTimeout(bytes32 id) external {
        Dispute storage d = _requireStatus(id, DisputeStatus.Open);
        uint256 at = uint256(d.roundStartedAt) + DISPUTE_TIMEOUT;
        if (block.timestamp <= at) revert TimeoutNotReached(at);
        d.status = DisputeStatus.Executed;
        emit DisputeTimedOut(id);
        escrow.settleStatusQuo(id);
    }

    function getDispute(bytes32 id) external view returns (Dispute memory) {
        return _disputes[id];
    }

    function _assign(bytes32 id, Dispute storage d, address arbitrator) private {
        d.arbitrator = arbitrator;
        d.assignedAt = uint64(block.timestamp);
        emit ArbitratorAssigned(id, arbitrator, d.round);
    }

    /// @dev Also rejects disputes whose escrow was closed by a mutual settlement.
    function _requireStatus(bytes32 id, DisputeStatus expected) private view returns (Dispute storage d) {
        d = _disputes[id];
        if (d.status != expected) revert InvalidDisputeStatus(d.status);
        if (escrow.statusOf(id) != EscrowStatus.Disputed) revert EscrowNotDisputed();
    }

    function _requireParty(bytes32 id, address account) private view {
        (address buyer, address supplier) = agreements.parties(id);
        if (account != buyer && account != supplier) revert NotParty();
    }
}
