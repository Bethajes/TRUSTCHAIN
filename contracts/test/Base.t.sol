// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ProtocolDeployer} from "../script/ProtocolDeployer.sol";
import {RoleManager} from "../src/RoleManager.sol";
import {PaymentTokenRegistry} from "../src/PaymentTokenRegistry.sol";
import {FeeManager} from "../src/FeeManager.sol";
import {TradeAgreement} from "../src/TradeAgreement.sol";
import {TradeEscrow} from "../src/TradeEscrow.sol";
import {ReputationRegistry} from "../src/ReputationRegistry.sol";
import {DisputeResolution} from "../src/DisputeResolution.sol";
import {ProductRegistry} from "../src/ProductRegistry.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {Terms, Milestone, EscrowStatus} from "../src/Types.sol";

abstract contract BaseTest is Test {
    uint256 internal constant BUYER_KEY = 0xB0B;
    uint256 internal constant SUPPLIER_KEY = 0x5E11;
    uint256 internal constant VERIFIER_KEY = 0xFE41;
    uint128 internal constant TOTAL = 100_000e6;
    uint16 internal constant FEE = 50;
    bytes32 internal constant EVIDENCE = keccak256("evidence");

    RoleManager internal roles;
    PaymentTokenRegistry internal tokens;
    FeeManager internal fees;
    TradeAgreement internal agreements;
    TradeEscrow internal escrow;
    ReputationRegistry internal reputation;
    DisputeResolution internal disputes;
    ProductRegistry internal products;
    MockUSDC internal usdc;

    address internal buyer = vm.addr(BUYER_KEY);
    address internal supplier = vm.addr(SUPPLIER_KEY);
    address internal verifier = vm.addr(VERIFIER_KEY);
    address internal arbitrator = makeAddr("arbitrator");
    address internal arbitrator2 = makeAddr("arbitrator2");
    address internal treasury = makeAddr("treasury");
    address internal stranger = makeAddr("stranger");

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        ProtocolDeployer.Protocol memory p = ProtocolDeployer.deploy(address(this), address(this), 0, FEE, treasury);
        roles = p.roles;
        tokens = p.tokens;
        fees = p.fees;
        agreements = p.agreements;
        escrow = p.escrow;
        reputation = p.reputation;
        disputes = p.disputes;
        products = p.products;

        roles.grantRole(roles.VERIFIER_ROLE(), verifier);
        roles.grantRole(roles.ARBITRATOR_ROLE(), arbitrator);
        roles.grantRole(roles.ARBITRATOR_ROLE(), arbitrator2);
        roles.grantRole(roles.DISPUTE_MANAGER_ROLE(), address(this));
        roles.grantRole(roles.TREASURER_ROLE(), address(this));
        roles.grantRole(roles.PAUSER_ROLE(), address(this));

        usdc = new MockUSDC();
        tokens.setSupported(address(usdc), true);
        deal(address(usdc), buyer, 10_000_000e6);
        vm.prank(buyer);
        usdc.approve(address(escrow), type(uint256).max);
    }

    /// @dev supplier logs preparation (0), verifier inspects (30%), verifier confirms export (30%), buyer receives (40%)
    function defaultTerms() internal view returns (Terms memory t) {
        t.buyer = buyer;
        t.supplier = supplier;
        t.token = address(usdc);
        t.totalAmount = TOTAL;
        t.feeBps = FEE;
        t.challengePeriod = 1 days;
        t.fundingDeadline = uint64(block.timestamp + 3 days);
        t.signatureDeadline = uint64(block.timestamp + 1 days);
        t.arbitrator = arbitrator;
        t.documentHash = keccak256("contract.pdf");
        t.salt = bytes32(uint256(1));
        t.milestones = new Milestone[](4);
        t.milestones[0] = Milestone("PREPARED", supplier, 0, uint64(block.timestamp + 10 days));
        t.milestones[1] = Milestone("INSPECTED", verifier, 30_000e6, uint64(block.timestamp + 20 days));
        t.milestones[2] = Milestone("EXPORTED", verifier, 30_000e6, uint64(block.timestamp + 30 days));
        t.milestones[3] = Milestone("RECEIVED", buyer, 40_000e6, uint64(block.timestamp + 60 days));
    }

    function sign(uint256 key, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", agreements.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function create(Terms memory t) internal returns (bytes32 id) {
        id = agreements.hashTerms(t);
        return agreements.createAgreement(t, sign(BUYER_KEY, id), sign(SUPPLIER_KEY, id));
    }

    function createFunded() internal returns (bytes32 id) {
        id = create(defaultTerms());
        vm.prank(buyer);
        escrow.fund(id);
    }

    function attest(bytes32 id, uint256 index, address who, bool passed) internal {
        vm.prank(who);
        agreements.attestMilestone(id, index, passed, EVIDENCE);
    }

    function openDispute(bytes32 id, address who) internal {
        vm.prank(who);
        disputes.openDispute(id, EVIDENCE, "ipfs://evidence");
    }

    function assertStatus(bytes32 id, EscrowStatus expected) internal view {
        assertEq(uint8(escrow.statusOf(id)), uint8(expected), "escrow status");
    }

    function assertSolvent() internal view {
        assertEq(usdc.balanceOf(address(escrow)), escrow.liabilities(address(usdc)), "solvency");
    }

    function credit(address who) internal view returns (uint256) {
        return escrow.claimable(address(usdc), who);
    }
}
