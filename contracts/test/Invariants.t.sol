// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BaseTest} from "./Base.t.sol";
import {Test} from "forge-std/Test.sol";
import {TradeEscrow} from "../src/TradeEscrow.sol";
import {TradeAgreement} from "../src/TradeAgreement.sol";
import {DisputeResolution} from "../src/DisputeResolution.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {ITradeAgreement} from "../src/interfaces/IProtocol.sol";
import {EscrowStatus, Terms} from "../src/Types.sol";

/// @dev Drives random sequences of valid actions over several concurrent trades.
contract Handler is Test {
    TradeEscrow internal escrow;
    TradeAgreement internal agreements;
    DisputeResolution internal disputes;
    MockUSDC internal usdc;
    address internal manager;
    address internal arb2;
    bytes32[] public ids;

    uint256 public deposited;
    uint256 public withdrawn;
    mapping(bytes32 => bool) public wasClosed;
    mapping(string => uint256) public calls;

    constructor(
        TradeEscrow e,
        TradeAgreement a,
        DisputeResolution d,
        MockUSDC u,
        bytes32[] memory ids_,
        address arb2_
    ) {
        escrow = e;
        agreements = a;
        disputes = d;
        usdc = u;
        manager = msg.sender;
        ids = ids_;
        arb2 = arb2_;
    }

    function _pick(uint256 seed, EscrowStatus wanted) internal view returns (bytes32) {
        for (uint256 i; i < ids.length; ++i) {
            bytes32 id = ids[(seed % ids.length + i) % ids.length];
            if (escrow.statusOf(id) == wanted) return id;
        }
        return 0;
    }

    function _track(bytes32 id) internal {
        EscrowStatus s = escrow.statusOf(id);
        if (s > EscrowStatus.Disputed) wasClosed[id] = true;
    }

    function fund(uint256 seed) external {
        bytes32 id = _pick(seed, EscrowStatus.None);
        if (id == 0) return;
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        if (block.timestamp > a.fundingDeadline) return;
        vm.prank(a.buyer);
        escrow.fund(id);
        deposited += a.totalAmount;
        ++calls["fund"];
    }

    function attest(uint256 seed, bool passed) external {
        bytes32 id = _pick(seed, EscrowStatus.Active);
        if (id == 0) return;
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        if (a.nextMilestone == a.milestoneCount) return;
        ITradeAgreement.MilestoneState memory m = agreements.getMilestone(id, a.nextMilestone);
        if (block.timestamp > m.terms.deadline) return;
        vm.prank(m.terms.attestor);
        agreements.attestMilestone(id, a.nextMilestone, passed || seed % 3 != 0, "e");
        ++calls["attest"];
    }

    function release(uint256 seed) external {
        bytes32 id = _pick(seed, EscrowStatus.Active);
        if (id == 0) return;
        try escrow.release(id) {
            ++calls["release"];
        } catch {}
        _track(id);
    }

    function refund(uint256 seed) external {
        bytes32 id = _pick(seed, EscrowStatus.Active);
        if (id == 0) return;
        uint256 at = escrow.refundAvailableAt(id);
        if (block.timestamp <= at) {
            if (seed % 4 != 0) return;
            vm.warp(at + 1);
        }
        escrow.refund(id);
        ++calls["refund"];
        _track(id);
    }

    function settle(uint256 seed, uint256 amount) external {
        bytes32 id = _pick(seed, seed % 2 == 0 ? EscrowStatus.Active : EscrowStatus.Disputed);
        if (id == 0) return;
        (address buyer, address supplier) = agreements.parties(id);
        uint128 value = uint128(bound(amount, 0, escrow.getEscrow(id).locked));
        vm.prank(buyer);
        escrow.offerSettlement(id, value);
        vm.prank(supplier);
        escrow.acceptSettlement(id, value);
        ++calls["settle"];
        _track(id);
    }

    function dispute(uint256 seed) external {
        bytes32 id = _pick(seed, EscrowStatus.Active);
        if (id == 0) return;
        (address buyer, address supplier) = agreements.parties(id);
        vm.prank(seed % 2 == 0 ? buyer : supplier);
        disputes.openDispute(id, "e", "");
        ++calls["dispute"];
    }

    function resolve(uint256 seed, uint16 bps, bool appealed, bool timeout) external {
        bytes32 id = _pick(seed, EscrowStatus.Disputed);
        if (id == 0) return;
        bps = uint16(bound(bps, 0, 10_000));
        if (timeout) {
            skip(61 days);
            disputes.resolveTimeout(id);
        } else {
            vm.prank(disputes.getDispute(id).arbitrator);
            disputes.decide(id, bps, "d");
            if (appealed) {
                (address buyer,) = agreements.parties(id);
                vm.prank(buyer);
                disputes.appeal(id);
                vm.prank(manager);
                disputes.assignArbitrator(id, arb2);
                vm.prank(arb2);
                disputes.decide(id, bps, "d2");
            } else {
                skip(3 days + 1);
            }
            disputes.execute(id);
        }
        ++calls["resolve"];
        _track(id);
    }

    function withdraw(uint256 seed) external {
        (address buyer, address supplier) = agreements.parties(ids[seed % ids.length]);
        address who = seed % 3 == 0 ? buyer : seed % 3 == 1 ? supplier : makeAddr("treasury");
        uint256 amount = escrow.claimable(address(usdc), who);
        if (amount == 0) return;
        escrow.withdrawFor(address(usdc), who);
        withdrawn += amount;
        ++calls["withdraw"];
    }

    function wait_(uint256 seconds_) external {
        skip(bound(seconds_, 1 hours, 2 days));
    }

    function idCount() external view returns (uint256) {
        return ids.length;
    }
}

contract InvariantsTest is BaseTest {
    Handler internal handler;

    function setUp() public override {
        super.setUp();
        bytes32[] memory ids = new bytes32[](8);
        for (uint256 i; i < 8; ++i) {
            ids[i] = _createSalted(i);
        }
        handler = new Handler(escrow, agreements, disputes, usdc, ids, arbitrator2);
        targetContract(address(handler));
    }

    function _createSalted(uint256 i) internal returns (bytes32) {
        Terms memory t = defaultTerms();
        t.salt = bytes32(i + 100);
        t.fundingDeadline = uint64(block.timestamp + 9 days);
        return create(t);
    }

    /// Tokens held always equal what the contract owes.
    function invariant_Solvency() public view {
        uint256 owed;
        for (uint256 i; i < handler.idCount(); ++i) {
            owed += escrow.getEscrow(handler.ids(i)).locked;
        }
        owed += credit(buyer) + credit(supplier) + credit(treasury);
        assertEq(owed, escrow.liabilities(address(usdc)), "liabilities");
        assertEq(owed, usdc.balanceOf(address(escrow)), "balance");
    }

    /// Nothing is created or destroyed.
    function invariant_Conservation() public view {
        assertEq(handler.deposited(), handler.withdrawn() + usdc.balanceOf(address(escrow)));
    }

    /// Closed escrows stay closed and hold nothing.
    function invariant_TerminalStatesAreFinal() public view {
        for (uint256 i; i < handler.idCount(); ++i) {
            bytes32 id = handler.ids(i);
            if (!handler.wasClosed(id)) continue;
            assertGt(uint8(escrow.statusOf(id)), uint8(EscrowStatus.Disputed));
            assertEq(escrow.getEscrow(id).locked, 0);
        }
    }

    /// The supplier is never paid above the agreed total, and fees never exceed the signed rate.
    function invariant_BoundedPayouts() public view {
        for (uint256 i; i < handler.idCount(); ++i) {
            assertLe(escrow.getEscrow(handler.ids(i)).paidToSupplier, TOTAL);
        }
        assertLe(credit(treasury) + usdc.balanceOf(treasury), (handler.deposited() * FEE) / 10_000);
    }

    /// Counters match the number of closed trades.
    function invariant_ReputationMatchesOutcomes() public view {
        uint256 closed;
        for (uint256 i; i < handler.idCount(); ++i) {
            if (handler.wasClosed(handler.ids(i))) ++closed;
        }
        (uint32 c, uint32 r, uint32 s) = _counts(supplier);
        assertEq(uint256(c) + r + s, closed);
    }

    function _counts(address who) internal view returns (uint32, uint32, uint32) {
        return (
            reputation.reputationOf(who).completed,
            reputation.reputationOf(who).refunded,
            reputation.reputationOf(who).settled
        );
    }
}
