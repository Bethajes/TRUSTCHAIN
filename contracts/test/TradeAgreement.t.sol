// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BaseTest} from "./Base.t.sol";
import {TradeAgreement} from "../src/TradeAgreement.sol";
import {ProtocolAccess} from "../src/ProtocolAccess.sol";
import {ITradeAgreement} from "../src/interfaces/IProtocol.sol";
import {Terms, Milestone, MilestoneStatus} from "../src/Types.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

contract SmartWallet is IERC1271 {
    address private immutable OWNER;

    constructor(address owner) {
        OWNER = owner;
    }

    function isValidSignature(bytes32 hash, bytes memory sig) external view returns (bytes4) {
        return ECDSA.recover(hash, sig) == OWNER ? IERC1271.isValidSignature.selector : bytes4(0);
    }
}

contract TradeAgreementTest is BaseTest {
    function expectInvalid(Terms memory t, string memory reason) internal {
        bytes32 id = agreements.hashTerms(t);
        bytes memory b = sign(BUYER_KEY, id);
        bytes memory s = sign(SUPPLIER_KEY, id);
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.InvalidTerms.selector, reason));
        agreements.createAgreement(t, b, s);
    }

    function test_CreateStoresTerms() public {
        Terms memory t = defaultTerms();
        bytes32 id = create(t);
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        assertEq(a.buyer, buyer);
        assertEq(a.supplier, supplier);
        assertEq(a.totalAmount, TOTAL);
        assertEq(a.finalDeadline, t.milestones[3].deadline);
        assertEq(a.milestoneCount, 4);
        assertEq(agreements.getMilestone(id, 1).terms.attestor, verifier);
    }

    function test_HashMatchesPlainEip712Encoding() public view {
        Terms memory t = defaultTerms();
        bytes32[] memory h = new bytes32[](4);
        bytes32 mType = keccak256("Milestone(bytes32 kind,address attestor,uint128 amount,uint64 deadline)");
        for (uint256 i; i < 4; ++i) {
            h[i] = keccak256(abi.encode(mType, t.milestones[i]));
        }
        bytes memory head = abi.encode(
            keccak256(
                "Terms(address buyer,address supplier,address token,uint128 totalAmount,uint16 feeBps,uint32 challengePeriod,uint64 fundingDeadline,uint64 signatureDeadline,address arbitrator,bytes32 documentHash,bytes32 salt,Milestone[] milestones)Milestone(bytes32 kind,address attestor,uint128 amount,uint64 deadline)"
            ),
            t.buyer,
            t.supplier,
            t.token,
            t.totalAmount,
            t.feeBps
        );
        bytes memory tail = abi.encode(t.challengePeriod, t.fundingDeadline, t.signatureDeadline, t.arbitrator);
        bytes memory end = abi.encode(t.documentHash, t.salt, keccak256(abi.encodePacked(h)));
        assertEq(agreements.hashTerms(t), keccak256(bytes.concat(head, tail, end)));
    }

    function test_SignedTermsCannotBeReplayed() public {
        Terms memory t = defaultTerms();
        bytes32 id = create(t);
        bytes memory b = sign(BUYER_KEY, id);
        bytes memory s = sign(SUPPLIER_KEY, id);
        vm.expectRevert(TradeAgreement.AgreementExists.selector);
        agreements.createAgreement(t, b, s);
    }

    function test_SignatureFromAnotherChainIsRejected() public {
        Terms memory t = defaultTerms();
        bytes32 id = agreements.hashTerms(t);
        bytes memory b = sign(BUYER_KEY, id);
        bytes memory s = sign(SUPPLIER_KEY, id);
        vm.chainId(999);
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.InvalidSignature.selector, buyer));
        agreements.createAgreement(t, b, s);
    }

    function test_ForgedOrSwappedSignaturesAreRejected() public {
        Terms memory t = defaultTerms();
        bytes32 id = agreements.hashTerms(t);
        bytes memory b = sign(BUYER_KEY, id);
        bytes memory s = sign(SUPPLIER_KEY, id);
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.InvalidSignature.selector, buyer));
        agreements.createAgreement(t, s, b);
        t.milestones[1].attestor = stranger; // tampered after signing
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.InvalidSignature.selector, buyer));
        agreements.createAgreement(t, b, s);
    }

    function test_RevokedTermsCannotBeRegistered() public {
        Terms memory t = defaultTerms();
        bytes32 id = agreements.hashTerms(t);
        bytes memory b = sign(BUYER_KEY, id);
        bytes memory s = sign(SUPPLIER_KEY, id);
        vm.prank(supplier);
        agreements.revokeTerms(id);
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.TermsWereRevoked.selector, supplier));
        agreements.createAgreement(t, b, s);
    }

    function test_ExpiredSignature() public {
        Terms memory t = defaultTerms();
        bytes32 id = agreements.hashTerms(t);
        bytes memory b = sign(BUYER_KEY, id);
        bytes memory s = sign(SUPPLIER_KEY, id);
        vm.warp(t.signatureDeadline + 1);
        vm.expectRevert(TradeAgreement.SignatureExpired.selector);
        agreements.createAgreement(t, b, s);
    }

    function test_SmartWalletBuyer() public {
        Terms memory t = defaultTerms();
        t.buyer = address(new SmartWallet(buyer));
        t.milestones[3].attestor = t.buyer;
        assertEq(agreements.getAgreement(create(t)).buyer, t.buyer);
    }

    function test_InvalidTerms() public {
        Terms memory t = defaultTerms();
        t.supplier = buyer;
        expectInvalid(t, "same party");
        t = defaultTerms();
        t.buyer = address(0);
        expectInvalid(t, "party");
        t = defaultTerms();
        t.arbitrator = supplier;
        expectInvalid(t, "arbitrator");
        t = defaultTerms();
        t.token = stranger;
        expectInvalid(t, "token");
        t = defaultTerms();
        t.feeBps = 0;
        expectInvalid(t, "fee");
        t = defaultTerms();
        t.challengePeriod = 8 days;
        expectInvalid(t, "challenge period");
        t = defaultTerms();
        t.fundingDeadline = uint64(block.timestamp - 1);
        expectInvalid(t, "funding deadline");
        t = defaultTerms();
        t.milestones = new Milestone[](0);
        expectInvalid(t, "milestone count");
        t.milestones = new Milestone[](17);
        expectInvalid(t, "milestone count");
        t = defaultTerms();
        t.milestones[1].attestor = address(0);
        expectInvalid(t, "attestor");
        t = defaultTerms();
        t.milestones[1].attestor = supplier;
        expectInvalid(t, "self-attested payment");
        t = defaultTerms();
        t.milestones[2].deadline = t.milestones[1].deadline - 1;
        expectInvalid(t, "milestone deadline");
        t = defaultTerms();
        t.milestones[3].deadline = uint64(block.timestamp + 731 days);
        expectInvalid(t, "duration");
        t = defaultTerms();
        t.milestones[3].amount = 0;
        expectInvalid(t, "last milestone unpaid");
        t = defaultTerms();
        t.milestones[3].amount += 1;
        expectInvalid(t, "amount sum");
    }

    function test_AttestationRules() public {
        bytes32 id = createFunded();
        vm.expectRevert(TradeAgreement.NotAttestor.selector);
        attest(id, 0, stranger, true);
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.MilestoneOutOfOrder.selector, 0));
        attest(id, 1, verifier, true);
        attest(id, 0, supplier, true);
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.MilestoneOutOfOrder.selector, 1));
        attest(id, 0, supplier, true);
        vm.expectRevert(TradeAgreement.NotAttestor.selector);
        attest(id, 1, supplier, true);
        vm.expectRevert(TradeAgreement.EvidenceRequired.selector);
        vm.prank(verifier);
        agreements.attestMilestone(id, 1, true, 0);
        vm.expectRevert(TradeAgreement.UnknownAgreement.selector);
        attest(bytes32("nope"), 0, supplier, true);
    }

    function test_AttestorLosingAccreditationCannotAttest() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        bytes32 role = roles.VERIFIER_ROLE();
        roles.revokeRole(role, verifier);
        vm.expectRevert(abi.encodeWithSelector(ProtocolAccess.MissingRole.selector, role, verifier));
        attest(id, 1, verifier, true);
    }

    function test_AttestationNeedsActiveEscrowAndDeadline() public {
        bytes32 id = create(defaultTerms());
        vm.expectRevert(TradeAgreement.EscrowNotActive.selector);
        attest(id, 0, supplier, true);
        vm.prank(buyer);
        escrow.fund(id);
        uint64 deadline = agreements.getMilestone(id, 0).terms.deadline;
        vm.warp(deadline + 1);
        vm.expectRevert(TradeAgreement.MilestoneDeadlinePassed.selector);
        attest(id, 0, supplier, true);
        vm.warp(deadline); // the exact deadline is still valid
        attest(id, 0, supplier, true);
    }

    function test_FailedMilestoneCanBeRemediated() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, false);
        uint64 failedAt = agreements.getAgreement(id).failedAt;
        assertEq(failedAt, block.timestamp);
        skip(1 days);
        attest(id, 1, verifier, false);
        assertEq(agreements.getAgreement(id).failedAt, failedAt, "first failure time is kept");
        attest(id, 1, verifier, true);
        assertEq(agreements.getAgreement(id).failedAt, 0);
        assertEq(uint8(agreements.getMilestone(id, 1).status), uint8(MilestoneStatus.Passed));
    }

    function test_AttestBySigAndReplay() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = sign(
            VERIFIER_KEY, keccak256(abi.encode(agreements.ATTESTATION_TYPEHASH(), id, 1, false, EVIDENCE, 0, deadline))
        );
        vm.prank(stranger);
        agreements.attestMilestoneBySig(id, 1, verifier, false, EVIDENCE, deadline, sig);
        assertEq(agreements.nonces(verifier), 1);
        // A failed milestone stays open, so only the nonce stops this replay.
        vm.expectRevert(abi.encodeWithSelector(TradeAgreement.InvalidSignature.selector, verifier));
        agreements.attestMilestoneBySig(id, 1, verifier, false, EVIDENCE, deadline, sig);
        vm.warp(deadline + 1);
        vm.expectRevert(TradeAgreement.SignatureExpired.selector);
        agreements.attestMilestoneBySig(id, 1, verifier, false, EVIDENCE, deadline, sig);
    }

    function testFuzz_AmountsMustSum(uint128 a, uint128 b, uint128 total) public {
        b = uint128(bound(b, 1, type(uint128).max));
        Terms memory t = defaultTerms();
        t.totalAmount = total;
        t.milestones = new Milestone[](2);
        t.milestones[0] = Milestone("A", verifier, a, t.fundingDeadline);
        t.milestones[1] = Milestone("B", buyer, b, t.fundingDeadline);
        if (uint256(a) + b == total) create(t);
        else expectInvalid(t, "amount sum");
    }
}
