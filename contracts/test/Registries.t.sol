// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BaseTest} from "./Base.t.sol";
import {ProductRegistry} from "../src/ProductRegistry.sol";
import {ReputationRegistry} from "../src/ReputationRegistry.sol";
import {RoleManager} from "../src/RoleManager.sol";
import {FeeManager} from "../src/FeeManager.sol";
import {PaymentTokenRegistry} from "../src/PaymentTokenRegistry.sol";
import {ProtocolAccess} from "../src/ProtocolAccess.sol";
import {ThresholdOracleAdapter} from "../src/oracle/ThresholdOracleAdapter.sol";
import {EscrowStatus, Terms} from "../src/Types.sol";
import {IRoleManager} from "../src/interfaces/IProtocol.sol";

contract RegistriesTest is BaseTest {
    bytes32 internal constant META = keccak256("meta");

    function register(address who, string memory ref, bytes32 agreementId) internal returns (bytes32) {
        vm.prank(who);
        return products.registerBatch(ref, agreementId, "COFFEE", "ET-SIDAMA", META, "ipfs://meta");
    }

    // --------------------------------------------------------------- products

    function test_BatchLifecycle() public {
        bytes32 agreementId = create(defaultTerms());
        bytes32 id = register(supplier, "SID-2027-001", agreementId);
        assertEq(id, products.computeBatchId(supplier, "SID-2027-001"));
        vm.expectRevert(ProductRegistry.BatchExists.selector);
        register(supplier, "SID-2027-001", 0);
        assertTrue(register(stranger, "SID-2027-001", 0) != id, "references are scoped to the supplier");

        bytes32 doc = keccak256("certificate.pdf");
        vm.prank(supplier);
        products.addDocument(id, doc, "ORIGIN_CERT", "ipfs://doc");
        (bool ok, address by,,) = products.verifyDocument(id, doc);
        assertTrue(ok);
        assertEq(by, supplier);
        (ok,,,) = products.verifyDocument(id, keccak256("tampered.pdf"));
        assertFalse(ok);
        vm.prank(verifier);
        vm.expectRevert(ProductRegistry.DocumentExists.selector);
        products.addDocument(id, doc, "ORIGIN_CERT", "ipfs://doc");
        vm.prank(stranger);
        vm.expectRevert(ProductRegistry.NotAuthorized.selector);
        products.addDocument(id, keccak256("x"), "X", "");

        vm.prank(verifier);
        products.attestInspection(id, true, EVIDENCE, "ipfs://report");
        vm.prank(supplier);
        vm.expectRevert();
        products.attestInspection(id, true, EVIDENCE, "ipfs://report");

        vm.prank(stranger);
        vm.expectRevert(ProductRegistry.NotAuthorized.selector);
        products.offerCustody(id, stranger);
        vm.prank(supplier);
        products.offerCustody(id, buyer);
        vm.prank(stranger);
        vm.expectRevert(ProductRegistry.NotAuthorized.selector);
        products.acceptCustody(id, 0);
        vm.prank(buyer);
        products.acceptCustody(id, EVIDENCE);
        assertEq(products.getBatch(id).custodian, buyer);

        vm.prank(buyer);
        vm.expectRevert(ProductRegistry.NotAuthorized.selector);
        products.recallBatch(id, EVIDENCE);
        vm.prank(supplier);
        products.recallBatch(id, EVIDENCE);
        vm.prank(supplier);
        vm.expectRevert(ProductRegistry.BatchNotActive.selector);
        products.addDocument(id, keccak256("late"), "X", "");
    }

    function test_InspectorCannotInspectOwnBatch() public {
        bytes32 id = register(verifier, "OWN", 0);
        vm.prank(verifier);
        vm.expectRevert(ProductRegistry.NotAuthorized.selector);
        products.attestInspection(id, true, EVIDENCE, "");
    }

    function test_BatchValidation() public {
        bytes32 agreementId = create(defaultTerms());
        vm.expectRevert(ProductRegistry.AgreementMismatch.selector);
        register(buyer, "X", agreementId);
        vm.expectRevert(ProductRegistry.EmptyValue.selector);
        register(supplier, "", 0);
    }

    // ------------------------------------------------------------- reputation

    function test_ReputationOnlyFromEscrow() public {
        vm.expectRevert(ReputationRegistry.OnlyEscrow.selector);
        reputation.recordOutcome("x", buyer, supplier, address(usdc), 1, EscrowStatus.Completed);
    }

    function test_RatingRules() public {
        bytes32 id = createFunded();
        vm.prank(buyer);
        vm.expectRevert(ReputationRegistry.NotRateable.selector); // still running
        reputation.rate(id, 5, 0);
        vm.prank(buyer);
        escrow.offerSettlement(id, 0);
        vm.prank(supplier);
        escrow.acceptSettlement(id, 0);

        vm.startPrank(buyer);
        vm.expectRevert(ReputationRegistry.InvalidScore.selector);
        reputation.rate(id, 6, 0);
        reputation.rate(id, 4, 0);
        vm.expectRevert(ReputationRegistry.AlreadyRated.selector);
        reputation.rate(id, 5, 0);
        vm.stopPrank();
        vm.prank(supplier);
        reputation.rate(id, 5, 0);
        vm.prank(stranger);
        vm.expectRevert(ReputationRegistry.NotRateable.selector);
        reputation.rate(id, 1, 0);
        assertEq(reputation.reputationOf(supplier).ratingSum, 4);
        assertEq(reputation.reputationOf(buyer).ratingCount, 1);
        assertEq(reputation.reputationOf(buyer).settled, 1);
    }

    function test_CancelledTradeIsNotRateable() public {
        bytes32 id = create(defaultTerms());
        vm.startPrank(buyer);
        escrow.cancelUnfunded(id);
        vm.expectRevert(ReputationRegistry.NotRateable.selector);
        reputation.rate(id, 1, 0);
        assertEq(reputation.reputationOf(supplier).uniqueCounterparties, 0);
    }

    function test_RepeatTradesDoNotInflateCounterparties() public {
        for (uint256 i = 1; i <= 3; ++i) {
            Terms memory t = defaultTerms();
            t.salt = bytes32(i);
            bytes32 id = create(t);
            vm.startPrank(buyer);
            escrow.fund(id);
            escrow.offerSettlement(id, 0);
            vm.stopPrank();
            vm.prank(supplier);
            escrow.acceptSettlement(id, 0);
        }
        assertEq(reputation.reputationOf(supplier).settled, 3);
        assertEq(reputation.reputationOf(supplier).uniqueCounterparties, 1);
    }

    // ------------------------------------------------------------ admin limits

    function test_PauseLimits() public {
        vm.prank(stranger);
        vm.expectRevert();
        roles.pause("x");
        vm.expectRevert(RoleManager.NotPaused.selector);
        roles.unpause();
        roles.pause("x");
        roles.unpause();
        assertFalse(roles.paused());
        vm.expectRevert(abi.encodeWithSelector(RoleManager.PauseOnCooldown.selector, block.timestamp + 14 days));
        roles.pause("again"); // chained pauses are not possible
        skip(14 days);
        roles.pause("ok");
    }

    function test_FeeLimits() public {
        vm.expectRevert(abi.encodeWithSelector(FeeManager.FeeTooHigh.selector, 201));
        fees.setFee(201, treasury);
        vm.expectRevert(ProtocolAccess.ZeroAddress.selector);
        fees.setFee(1, address(0));
        vm.prank(stranger);
        vm.expectRevert();
        fees.setFee(1, stranger);
    }

    function test_FeeChangeDoesNotAffectSignedAgreements() public {
        bytes32 id = createFunded();
        fees.setFee(200, treasury);
        vm.prank(buyer);
        escrow.offerSettlement(id, TOTAL);
        vm.prank(supplier);
        escrow.acceptSettlement(id, TOTAL);
        assertEq(credit(treasury), 500e6);
    }

    function test_TokenRegistryRules() public {
        vm.expectRevert(abi.encodeWithSelector(PaymentTokenRegistry.NotAContract.selector, stranger));
        tokens.setSupported(stranger, true);
        vm.prank(stranger);
        vm.expectRevert();
        tokens.setSupported(address(usdc), false);
    }

    // ----------------------------------------------------------------- oracle

    function test_OracleNeedsThresholdOnIdenticalClaim() public {
        address[] memory r = new address[](3);
        r[0] = makeAddr("r0");
        r[1] = makeAddr("r1");
        r[2] = makeAddr("r2");
        ThresholdOracleAdapter oracle = new ThresholdOracleAdapter(IRoleManager(address(roles)), agreements, r, 2);
        roles.grantRole(roles.VERIFIER_ROLE(), address(oracle));
        Terms memory t = defaultTerms();
        t.milestones[1].attestor = address(oracle);
        bytes32 id = create(t);
        vm.prank(buyer);
        escrow.fund(id);
        attest(id, 0, supplier, true);

        vm.expectRevert(ThresholdOracleAdapter.NotReporter.selector);
        oracle.report(id, 1, true, EVIDENCE);
        vm.startPrank(r[0]);
        oracle.report(id, 1, true, EVIDENCE);
        vm.expectRevert(ThresholdOracleAdapter.AlreadyReported.selector);
        oracle.report(id, 1, true, EVIDENCE);
        vm.stopPrank();
        vm.prank(r[1]);
        oracle.report(id, 1, true, keccak256("different data")); // disagreement does not add up
        assertEq(agreements.getAgreement(id).nextMilestone, 1);
        vm.prank(r[2]);
        oracle.report(id, 1, true, EVIDENCE);
        assertEq(agreements.getAgreement(id).nextMilestone, 2);
    }

    function test_OracleConfig() public {
        address[] memory r = new address[](2);
        r[0] = stranger;
        r[1] = stranger;
        vm.expectRevert(ThresholdOracleAdapter.InvalidConfig.selector);
        new ThresholdOracleAdapter(IRoleManager(address(roles)), agreements, r, 1);
        vm.expectRevert(ThresholdOracleAdapter.InvalidConfig.selector);
        new ThresholdOracleAdapter(IRoleManager(address(roles)), agreements, r, 3);
    }
}
