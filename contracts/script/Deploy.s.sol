// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {ProtocolDeployer} from "./ProtocolDeployer.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

/// @notice Deploys TrustChain and writes deployments/<chainId>.json.
/// Env: ADMIN_ADDRESS, FEE_RECIPIENT, FEE_BPS, SETTLEMENT_TOKEN, DEPLOYMENT_NAME (all optional; see docs/DEPLOYMENT.md).
contract Deploy is Script {
    error MainnetNotAllowed();

    function run() external {
        bool local = block.chainid == 31337;
        // Mainnet stays disabled in code until the contracts have had an independent audit.
        if (!local && block.chainid != 84532) revert MainnetNotAllowed();

        address deployer = msg.sender;
        address admin = vm.envOr("ADMIN_ADDRESS", deployer);
        address feeRecipient = vm.envOr("FEE_RECIPIENT", admin);
        uint16 feeBps = uint16(vm.envOr("FEE_BPS", uint256(50)));
        address token = vm.envOr("SETTLEMENT_TOKEN", address(0));

        vm.startBroadcast();
        uint256 startBlock = block.number;
        if (token == address(0)) token = address(new MockUSDC());
        ProtocolDeployer.Protocol memory p =
            ProtocolDeployer.deploy(deployer, deployer, local ? 0 : 2 days, feeBps, feeRecipient);

        p.roles.grantRole(p.roles.TREASURER_ROLE(), deployer);
        p.tokens.setSupported(token, true);
        p.roles.grantRole(p.roles.TREASURER_ROLE(), admin);
        p.roles.grantRole(p.roles.DISPUTE_MANAGER_ROLE(), admin);
        p.roles.grantRole(p.roles.PAUSER_ROLE(), admin);
        if (admin != deployer) {
            p.roles.renounceRole(p.roles.TREASURER_ROLE(), deployer);
            // The admin must call acceptDefaultAdminTransfer() after the delay.
            p.roles.beginDefaultAdminTransfer(admin);
        }
        vm.stopBroadcast();

        string memory k = "d";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "startBlock", startBlock);
        vm.serializeAddress(k, "roleManager", address(p.roles));
        vm.serializeAddress(k, "tokenRegistry", address(p.tokens));
        vm.serializeAddress(k, "feeManager", address(p.fees));
        vm.serializeAddress(k, "tradeAgreement", address(p.agreements));
        vm.serializeAddress(k, "tradeEscrow", address(p.escrow));
        vm.serializeAddress(k, "reputationRegistry", address(p.reputation));
        vm.serializeAddress(k, "disputeResolution", address(p.disputes));
        vm.serializeAddress(k, "productRegistry", address(p.products));
        string memory json = vm.serializeAddress(k, "settlementToken", token);
        string memory name = vm.envOr("DEPLOYMENT_NAME", vm.toString(block.chainid));
        vm.writeJson(json, string.concat("deployments/", name, ".json"));
        console2.log("TrustChain deployed on chain", block.chainid);
    }
}
