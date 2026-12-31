// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BaseTest} from "./Base.t.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {TradeEscrow} from "../src/TradeEscrow.sol";
import {Terms, EscrowStatus} from "../src/Types.sol";

/// @dev Calls back into the escrow during transfers.
contract ReentrantToken is ERC20 {
    TradeEscrow private immutable ESCROW;
    bytes private payload;
    bytes public result;
    bool public attempted;

    constructor(TradeEscrow e) ERC20("R", "R") {
        ESCROW = e;
    }

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function arm(bytes calldata p) external {
        payload = p;
    }

    function _update(address from, address to, uint256 v) internal override {
        super._update(from, to, v);
        if (payload.length != 0 && !attempted) {
            attempted = true;
            (, result) = address(ESCROW).call(payload);
        }
    }
}

contract FeeOnTransferToken is ERC20("F", "F") {
    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function _update(address from, address to, uint256 v) internal override {
        if (from != address(0) && to != address(0)) {
            super._update(from, address(1), v / 100);
            v -= v / 100;
        }
        super._update(from, to, v);
    }
}

/// @dev Returns false instead of reverting.
contract SilentFailToken is ERC20("S", "S") {
    function transferFrom(address, address, uint256) public pure override returns (bool) {
        return false;
    }
}

contract BlocklistToken is ERC20("B", "B") {
    mapping(address => bool) public blocked;

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function setBlocked(address a) external {
        blocked[a] = true;
    }

    function _update(address from, address to, uint256 v) internal override {
        require(!blocked[to], "blocked");
        super._update(from, to, v);
    }
}

contract AttacksTest is BaseTest {
    function createWith(address token) internal returns (bytes32) {
        tokens.setSupported(token, true);
        Terms memory t = defaultTerms();
        t.token = token;
        return create(t);
    }

    function test_ReentrancyOnWithdraw() public {
        ReentrantToken token = new ReentrantToken(escrow);
        token.mint(buyer, 2 * TOTAL);
        bytes32 id = createWith(address(token));
        vm.startPrank(buyer);
        token.approve(address(escrow), TOTAL);
        escrow.fund(id);
        token.transfer(address(escrow), TOTAL); // extra balance an attacker would try to drain
        escrow.offerSettlement(id, 0);
        vm.stopPrank();
        vm.prank(supplier);
        escrow.acceptSettlement(id, 0);

        token.arm(abi.encodeCall(TradeEscrow.withdrawFor, (address(token), buyer)));
        escrow.withdrawFor(address(token), buyer);
        assertTrue(token.attempted());
        assertEq(bytes4(token.result()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(token.balanceOf(buyer), TOTAL);
    }

    function test_ReentrancyOnFund() public {
        ReentrantToken token = new ReentrantToken(escrow);
        token.mint(buyer, TOTAL);
        bytes32 id = createWith(address(token));
        token.arm(abi.encodeCall(TradeEscrow.release, (id)));
        vm.startPrank(buyer);
        token.approve(address(escrow), TOTAL);
        escrow.fund(id);
        assertEq(bytes4(token.result()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
    }

    function test_FeeOnTransferTokenRejected() public {
        FeeOnTransferToken token = new FeeOnTransferToken();
        token.mint(buyer, TOTAL);
        bytes32 id = createWith(address(token));
        vm.startPrank(buyer);
        token.approve(address(escrow), TOTAL);
        vm.expectRevert(TradeEscrow.UnexpectedTokenBehaviour.selector);
        escrow.fund(id);
    }

    function test_SilentlyFailingTokenRejected() public {
        SilentFailToken token = new SilentFailToken();
        bytes32 id = createWith(address(token));
        vm.prank(buyer);
        vm.expectRevert();
        escrow.fund(id);
        assertStatus(id, EscrowStatus.None);
    }

    /// @dev A blocklisted supplier must not stop the buyer from being paid.
    function test_BlockedRecipientCannotBlockSettlement() public {
        BlocklistToken token = new BlocklistToken();
        token.mint(buyer, TOTAL);
        bytes32 id = createWith(address(token));
        vm.startPrank(buyer);
        token.approve(address(escrow), TOTAL);
        escrow.fund(id);
        vm.stopPrank();
        token.setBlocked(supplier);
        openDispute(id, buyer);
        vm.prank(arbitrator);
        disputes.decide(id, 5_000, EVIDENCE);
        skip(3 days + 1);
        disputes.execute(id);
        escrow.withdrawFor(address(token), buyer);
        assertEq(token.balanceOf(buyer), TOTAL / 2);
        address fresh = makeAddr("fresh");
        vm.prank(supplier); // the supplier can still redirect its own credit
        escrow.withdraw(address(token), fresh);
        assertGt(token.balanceOf(fresh), 0);
    }

    function test_CannotStealCreditOfAnotherAccount() public {
        bytes32 id = createFunded();
        vm.prank(buyer);
        escrow.offerSettlement(id, 0);
        vm.prank(supplier);
        escrow.acceptSettlement(id, 0);
        vm.prank(stranger);
        vm.expectRevert(TradeEscrow.NothingToWithdraw.selector);
        escrow.withdraw(address(usdc), stranger);
        uint256 before = usdc.balanceOf(buyer);
        vm.prank(stranger); // pushing is allowed, but only to the owner
        escrow.withdrawFor(address(usdc), buyer);
        assertEq(usdc.balanceOf(buyer) - before, TOTAL);
    }

    /// @dev Buyer reacts to an inspection in the challenge window; the race is resolved for whoever acts in time.
    function test_ChallengeWindowProtectsAgainstBadAttestation() public {
        bytes32 id = createFunded();
        attest(id, 0, supplier, true);
        attest(id, 1, verifier, true);
        vm.expectRevert(TradeEscrow.NothingToRelease.selector);
        vm.prank(supplier);
        escrow.release(id);
        openDispute(id, buyer);
        skip(2 days);
        vm.expectRevert(abi.encodeWithSelector(TradeEscrow.InvalidStatus.selector, EscrowStatus.Disputed));
        escrow.release(id);
    }

    function test_DirectDonationDoesNotBreakAccounting() public {
        bytes32 id = createFunded();
        vm.prank(buyer);
        usdc.transfer(address(escrow), 5e6);
        Terms memory t = defaultTerms();
        t.salt = bytes32(uint256(2));
        bytes32 second = create(t);
        vm.prank(buyer);
        escrow.fund(second);
        assertEq(escrow.liabilities(address(usdc)), 2 * TOTAL);
        assertStatus(id, EscrowStatus.Active);
    }
}
