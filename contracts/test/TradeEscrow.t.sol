// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BaseTest} from "./Base.t.sol";
import {TradeEscrow} from "../src/TradeEscrow.sol";
import {ProtocolAccess} from "../src/ProtocolAccess.sol";
import {EscrowStatus, Terms} from "../src/Types.sol";

contract TradeEscrowTest is BaseTest {
    function test_FullLifecycle() public {
        bytes32 id = createFunded();
        assertEq(usdc.balanceOf(address(escrow)), TOTAL);

        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        vm.expectRevert(TradeEscrow.NothingToRelease.selector); // zero-amount step 0 alone is in its challenge window
        escrow.release(id);
        skip(1 days);
        escrow.release(id);
        assertEq(credit(supplier), 30_000e6 - 150e6);
        assertEq(credit(treasury), 150e6);

        attest(id, 2, verifier, true);
        attest(id, 3, buyer, true);
        vm.expectRevert(TradeEscrow.NothingToRelease.selector); // step 2 is still challengeable and blocks step 3
        escrow.release(id);
        skip(1 days);
        escrow.release(id);
        assertStatus(id, EscrowStatus.Completed);
        assertSolvent();

        vm.prank(supplier);
        escrow.withdraw(address(usdc), supplier);
        escrow.withdrawFor(address(usdc), treasury);
        assertEq(usdc.balanceOf(supplier), 99_500e6);
        assertEq(usdc.balanceOf(treasury), 500e6);
        assertEq(usdc.balanceOf(address(escrow)), 0);
        assertEq(reputation.reputationOf(supplier).completed, 1);
        assertEq(reputation.settledVolume(supplier, address(usdc)), TOTAL);
    }

    function test_FundingRules() public {
        Terms memory t = defaultTerms();
        bytes32 id = create(t);
        vm.expectRevert(TradeEscrow.NotBuyer.selector);
        escrow.fund(id);
        vm.startPrank(buyer);
        escrow.fund(id);
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.InvalidStatus.selector, EscrowStatus.Active));
        escrow.fund(id);
        vm.stopPrank();

        t.salt = bytes32(uint256(2));
        id = create(t);
        vm.warp(t.fundingDeadline + 1);
        vm.prank(buyer);
        vm.expectRevert(TradeEscrow.FundingDeadlinePassed.selector);
        escrow.fund(id);
    }

    function test_DelistedTokenBlocksFundingButNotPayout() public {
        bytes32 funded = createFunded();
        Terms memory t = defaultTerms();
        t.salt = bytes32(uint256(2));
        bytes32 id = create(t);
        tokens.setSupported(address(usdc), false);
        vm.prank(buyer);
        vm.expectRevert(TradeEscrow.TokenNotSupported.selector);
        escrow.fund(id);

        attest(funded, 0, supplier, true);
        attest(funded, 1, verifier, true);
        skip(1 days);
        escrow.release(funded);
        escrow.withdrawFor(address(usdc), supplier);
        assertGt(usdc.balanceOf(supplier), 0);
    }

    function _permit(uint256 deadline) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
                buyer,
                address(escrow),
                uint256(TOTAL),
                usdc.nonces(buyer),
                deadline
            )
        );
        return vm.sign(BUYER_KEY, keccak256(abi.encodePacked("\x19\x01", usdc.DOMAIN_SEPARATOR(), structHash)));
    }

    function test_FundWithPermitSurvivesFrontRunPermit() public {
        vm.prank(buyer);
        usdc.approve(address(escrow), 0);
        bytes32 id = create(defaultTerms());
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _permit(deadline);
        vm.prank(stranger); // attacker spends the permit first
        usdc.permit(buyer, address(escrow), TOTAL, deadline, v, r, s);
        vm.prank(buyer);
        escrow.fundWithPermit(id, deadline, v, r, s);
        assertStatus(id, EscrowStatus.Active);
    }

    function test_CancelUnfunded() public {
        bytes32 id = create(defaultTerms());
        vm.expectRevert(TradeEscrow.NotParty.selector);
        escrow.cancelUnfunded(id);
        vm.prank(supplier);
        escrow.cancelUnfunded(id);
        assertStatus(id, EscrowStatus.Cancelled);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.InvalidStatus.selector, EscrowStatus.Cancelled));
        escrow.fund(id);

        bytes32 funded = createFunded2();
        vm.prank(supplier);
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.InvalidStatus.selector, EscrowStatus.Active));
        escrow.cancelUnfunded(funded);
    }

    function createFunded2() internal returns (bytes32 id) {
        Terms memory t = defaultTerms();
        t.salt = bytes32(uint256(2));
        id = create(t);
        vm.prank(buyer);
        escrow.fund(id);
    }

    function test_RefundAfterExpiry() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        uint256 at = escrow.refundAvailableAt(id);
        vm.warp(at); // boundary: not yet
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.RefundNotAvailable.selector, at));
        escrow.refund(id);
        vm.warp(at + 1);
        escrow.refund(id);
        assertStatus(id, EscrowStatus.Refunded);
        assertEq(credit(supplier), 30_000e6 - 150e6, "passed milestone is still paid");
        assertEq(credit(buyer), 70_000e6);
        assertSolvent();
    }

    function test_RefundAfterFailedMilestone() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, false);
        skip(7 days + 1);
        escrow.refund(id);
        assertEq(credit(buyer), TOTAL);
        assertEq(reputation.reputationOf(supplier).refunded, 1);
    }

    function test_RefundWhenAllPassedCompletes() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        attest(id, 2, verifier, true);
        attest(id, 3, buyer, true);
        vm.warp(escrow.refundAvailableAt(id) + 1);
        escrow.refund(id);
        assertStatus(id, EscrowStatus.Completed);
        assertEq(credit(buyer), 0);
    }

    function test_MutualSettlement() public {
        bytes32 id = createFunded();
        vm.prank(stranger);
        vm.expectRevert(TradeEscrow.NotParty.selector);
        escrow.offerSettlement(id, 1);
        vm.startPrank(supplier);
        vm.expectRevert(TradeEscrow.InvalidAmount.selector);
        escrow.offerSettlement(id, TOTAL + 1);
        escrow.offerSettlement(id, 20_000e6);
        vm.expectRevert(TradeEscrow.OfferMismatch.selector); // own offer
        escrow.acceptSettlement(id, 20_000e6);
        escrow.offerSettlement(id, 90_000e6); // swapped just before acceptance
        vm.stopPrank();
        vm.startPrank(buyer);
        vm.expectRevert(TradeEscrow.OfferMismatch.selector);
        escrow.acceptSettlement(id, 20_000e6);
        escrow.acceptSettlement(id, 90_000e6);
        vm.stopPrank();
        assertStatus(id, EscrowStatus.Settled);
        assertEq(credit(buyer), 10_000e6);
        assertSolvent();
    }

    function test_SettlementOfferGoesStaleAfterRelease() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        vm.prank(supplier);
        escrow.offerSettlement(id, 50_000e6);
        skip(1 days);
        escrow.release(id);
        vm.prank(buyer);
        vm.expectRevert(TradeEscrow.OfferMismatch.selector);
        escrow.acceptSettlement(id, 50_000e6);
    }

    function test_UnauthorizedSettlementEntryPoints() public {
        bytes32 id = createFunded();
        // The test contract is the protocol admin. Even it cannot settle.
        vm.expectRevert(TradeEscrow.OnlyDisputes.selector);
        escrow.lockForDispute(id);
        vm.expectRevert(TradeEscrow.OnlyDisputes.selector);
        escrow.settleDispute(id, 10_000);
        vm.expectRevert(TradeEscrow.OnlyDisputes.selector);
        escrow.settleStatusQuo(id);
        vm.expectRevert(TradeEscrow.NothingToRelease.selector);
        escrow.release(id);
    }

    function test_PauseBlocksSettlementButNotWithdrawal() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        skip(1 days);
        escrow.release(id);
        attest(id, 2, verifier, true);
        roles.pause("incident");
        vm.expectRevert(ProtocolAccess.ProtocolPaused.selector);
        escrow.release(id);
        vm.expectRevert(ProtocolAccess.ProtocolPaused.selector);
        escrow.refund(id);
        vm.prank(supplier);
        escrow.withdraw(address(usdc), supplier);
        skip(7 days); // expires by itself
        escrow.release(id);
    }

    function test_WithdrawRules() public {
        vm.expectRevert(TradeEscrow.NothingToWithdraw.selector);
        escrow.withdrawFor(address(usdc), stranger);
        vm.expectRevert(ProtocolAccess.ZeroAddress.selector);
        escrow.withdraw(address(usdc), address(0));
    }

    function testFuzz_SettlementConservesFunds(uint128 toSupplier) public {
        toSupplier = uint128(bound(toSupplier, 0, TOTAL));
        bytes32 id = createFunded();
        vm.prank(buyer);
        escrow.offerSettlement(id, toSupplier);
        vm.prank(supplier);
        escrow.acceptSettlement(id, toSupplier);
        assertEq(credit(buyer) + credit(supplier) + credit(treasury), TOTAL);
        assertEq(credit(buyer), TOTAL - toSupplier);
        assertSolvent();
    }
}
