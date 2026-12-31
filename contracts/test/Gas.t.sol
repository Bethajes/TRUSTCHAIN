// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {BaseTest} from "./Base.t.sol";
import {Terms} from "../src/Types.sol";

/// @notice Gas of each user-facing call, written to snapshots/GasTest.json by `forge test`.
contract GasTest is BaseTest {
    function test_GasBenchmarks() public {
        Terms memory t = defaultTerms();
        bytes32 id = agreements.hashTerms(t);
        bytes memory b = sign(BUYER_KEY, id);
        bytes memory s = sign(SUPPLIER_KEY, id);
        agreements.createAgreement(t, b, s);
        vm.snapshotGasLastCall("createAgreement_4_milestones");
        vm.prank(buyer);
        escrow.fund(id);
        vm.snapshotGasLastCall("fund");
        attest(id, 0, supplier, true);
        vm.snapshotGasLastCall("attestMilestone_supplier");
        attest(id, 1, verifier, true);
        vm.snapshotGasLastCall("attestMilestone_verifier");
        skip(1 days);
        escrow.release(id);
        vm.snapshotGasLastCall("release_2_milestones");
        attest(id, 2, verifier, true);
        attest(id, 3, buyer, true);
        skip(1 days);
        escrow.release(id);
        vm.snapshotGasLastCall("release_final");
        vm.prank(supplier);
        escrow.withdraw(address(usdc), supplier);
        vm.snapshotGasLastCall("withdraw");
        vm.prank(buyer);
        reputation.rate(id, 5, 0);
        vm.snapshotGasLastCall("rate");

        vm.prank(supplier);
        bytes32 batch = products.registerBatch(
            "SID-1",
            id,
            "COFFEE",
            "ET-SIDAMA",
            EVIDENCE,
            "ipfs://bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy"
        );
        vm.snapshotGasLastCall("registerBatch");
        vm.prank(supplier);
        products.addDocument(
            batch, EVIDENCE, "ORIGIN_CERT", "ipfs://bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy"
        );
        vm.snapshotGasLastCall("addDocument");
    }

    function test_GasDispute() public {
        bytes32 id = createFunded();
        openDispute(id, buyer);
        vm.snapshotGasLastCall("openDispute");
        vm.prank(arbitrator);
        disputes.decide(id, 5_000, EVIDENCE);
        vm.snapshotGasLastCall("decide");
        skip(3 days + 1);
        disputes.execute(id);
        vm.snapshotGasLastCall("execute_dispute");
    }
}
