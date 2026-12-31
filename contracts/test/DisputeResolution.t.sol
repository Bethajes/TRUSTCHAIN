// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BaseTest} from "./Base.t.sol";
import {DisputeResolution} from "../src/DisputeResolution.sol";
import {ProtocolAccess} from "../src/ProtocolAccess.sol";
import {TradeEscrow} from "../src/TradeEscrow.sol";
import {TradeAgreement} from "../src/TradeAgreement.sol";
import {EscrowStatus, Terms} from "../src/Types.sol";

contract DisputeResolutionTest is BaseTest {
    bytes32 internal constant DECISION = keccak256("decision");
    bytes32 internal id;

    function setUp() public override {
        super.setUp();
        id = createFunded();
    }

    function decide(address who, uint16 bps) internal {
        vm.prank(who);
        disputes.decide(id, bps, DECISION);
    }

    function test_DecisionPath() public {
        openDispute(id, buyer);
        assertStatus(id, EscrowStatus.Disputed);
        assertEq(disputes.getDispute(id).arbitrator, arbitrator, "agreed arbitrator auto-assigned");
        decide(arbitrator, 2_500);
        uint256 until = block.timestamp + 3 days;
        vm.expectRevert(abi.encodeWithSelector(DisputeResolution.AppealWindowOpen.selector, until));
        disputes.execute(id);
        vm.warp(until + 1);
        disputes.execute(id);
        assertStatus(id, EscrowStatus.Settled);
        assertEq(credit(buyer), 75_000e6);
        assertEq(credit(supplier), 25_000e6 - 125e6);
        assertSolvent();
        vm.expectRevert(
            abi.encodeWithSelector(
                DisputeResolution.InvalidDisputeStatus.selector, DisputeResolution.DisputeStatus.Executed
            )
        );
        disputes.execute(id);
    }

    function test_OpenFreezesEscrow() public {
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        skip(1 days);
        openDispute(id, buyer);
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.InvalidStatus.selector, EscrowStatus.Disputed));
        escrow.release(id);
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.InvalidStatus.selector, EscrowStatus.Disputed));
        escrow.refund(id);
        vm.expectRevert(TradeAgreement.EscrowNotActive.selector);
        attest(id, 2, verifier, true);
    }

    function test_OnlyPartiesOpenOnce() public {
        vm.expectRevert(DisputeResolution.NotParty.selector);
        openDispute(id, stranger);
        vm.prank(buyer);
        vm.expectRevert(DisputeResolution.EvidenceRequired.selector);
        disputes.openDispute(id, 0, "");
        openDispute(id, supplier);
        vm.expectRevert(
            abi.encodeWithSelector(
                DisputeResolution.InvalidDisputeStatus.selector, DisputeResolution.DisputeStatus.Open
            )
        );
        openDispute(id, buyer);
    }

    function test_CannotDisputeUnfunded() public {
        Terms memory t = defaultTerms();
        t.salt = bytes32(uint256(9));
        bytes32 other = create(t);
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.InvalidStatus.selector, EscrowStatus.None));
        openDispute(other, buyer);
    }

    function test_AppealGoesToDifferentArbitratorAndIsFinal() public {
        openDispute(id, buyer);
        decide(arbitrator, 0);
        vm.expectRevert(DisputeResolution.NotParty.selector);
        disputes.appeal(id);
        vm.prank(supplier);
        disputes.appeal(id);
        vm.expectRevert(DisputeResolution.IneligibleArbitrator.selector);
        disputes.assignArbitrator(id, arbitrator);
        disputes.assignArbitrator(id, arbitrator2);
        vm.expectRevert(DisputeResolution.NotAssignedArbitrator.selector);
        decide(arbitrator, 0);
        decide(arbitrator2, 10_000);
        vm.prank(buyer);
        vm.expectRevert(DisputeResolution.AppealUnavailable.selector);
        disputes.appeal(id);
        disputes.execute(id); // no second window
        assertEq(credit(supplier), 99_500e6);
    }

    function test_LateAppealRejected() public {
        openDispute(id, buyer);
        decide(arbitrator, 0);
        skip(3 days + 1);
        vm.prank(supplier);
        vm.expectRevert(DisputeResolution.AppealUnavailable.selector);
        disputes.appeal(id);
    }

    function test_AdminCannotSwapActiveArbitrator() public {
        openDispute(id, buyer);
        vm.expectRevert(DisputeResolution.ArbitratorStillActive.selector);
        disputes.assignArbitrator(id, arbitrator2);
        skip(14 days + 1);
        disputes.assignArbitrator(id, arbitrator2);
        assertEq(disputes.getDispute(id).arbitrator, arbitrator2);
    }

    function test_AssignmentRules() public {
        roles.revokeRole(roles.ARBITRATOR_ROLE(), arbitrator);
        openDispute(id, buyer);
        assertEq(disputes.getDispute(id).arbitrator, address(0), "unaccredited arbitrator skipped");
        roles.grantRole(roles.ARBITRATOR_ROLE(), buyer);
        vm.expectRevert(DisputeResolution.IneligibleArbitrator.selector);
        disputes.assignArbitrator(id, buyer);
        vm.expectRevert(DisputeResolution.IneligibleArbitrator.selector);
        disputes.assignArbitrator(id, stranger);
        bytes32 role = roles.DISPUTE_MANAGER_ROLE();
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(ProtocolAccess.MissingRole.selector, role, stranger));
        disputes.assignArbitrator(id, arbitrator2);
    }

    function test_InvalidDecisions() public {
        openDispute(id, buyer);
        vm.expectRevert(DisputeResolution.InvalidDecision.selector);
        decide(arbitrator, 10_001);
        vm.prank(arbitrator);
        vm.expectRevert(DisputeResolution.InvalidDecision.selector);
        disputes.decide(id, 1, 0);
        roles.revokeRole(roles.ARBITRATOR_ROLE(), arbitrator);
        vm.expectRevert();
        decide(arbitrator, 1);
    }

    function test_TimeoutSettlesByPassedMilestones() public {
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        openDispute(id, buyer);
        uint256 at = block.timestamp + 60 days;
        vm.warp(at);
        vm.expectRevert(abi.encodeWithSelector(DisputeResolution.TimeoutNotReached.selector, at));
        disputes.resolveTimeout(id);
        vm.warp(at + 1);
        disputes.resolveTimeout(id);
        assertEq(credit(supplier), 30_000e6 - 150e6);
        assertEq(credit(buyer), 70_000e6);
        assertSolvent();
    }

    function test_MutualSettlementEndsDispute() public {
        openDispute(id, buyer);
        vm.prank(buyer);
        escrow.offerSettlement(id, 40_000e6);
        vm.prank(supplier);
        escrow.acceptSettlement(id, 40_000e6);
        vm.expectRevert(DisputeResolution.EscrowNotDisputed.selector);
        decide(arbitrator, 0);
        vm.prank(buyer);
        vm.expectRevert(DisputeResolution.EscrowNotDisputed.selector);
        disputes.submitEvidence(id, EVIDENCE, "");
    }

    function test_SubmitEvidence() public {
        openDispute(id, buyer);
        vm.expectEmit(address(disputes));
        emit DisputeResolution.EvidenceSubmitted(id, supplier, EVIDENCE, "ipfs://x");
        vm.prank(supplier);
        disputes.submitEvidence(id, EVIDENCE, "ipfs://x");
        vm.expectRevert(DisputeResolution.NotParty.selector);
        disputes.submitEvidence(id, EVIDENCE, "ipfs://x");
    }

    function testFuzz_SplitConservesFunds(uint16 bps) public {
        bps = uint16(bound(bps, 0, 10_000));
        openDispute(id, buyer);
        decide(arbitrator, bps);
        skip(3 days + 1);
        disputes.execute(id);
        assertEq(credit(buyer) + credit(supplier) + credit(treasury), TOTAL);
        assertSolvent();
    }
}
