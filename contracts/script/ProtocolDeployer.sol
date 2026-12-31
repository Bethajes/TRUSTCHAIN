// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Vm} from "forge-std/Vm.sol";
import {RoleManager} from "../src/RoleManager.sol";
import {PaymentTokenRegistry} from "../src/PaymentTokenRegistry.sol";
import {FeeManager} from "../src/FeeManager.sol";
import {TradeAgreement} from "../src/TradeAgreement.sol";
import {TradeEscrow} from "../src/TradeEscrow.sol";
import {ReputationRegistry} from "../src/ReputationRegistry.sol";
import {DisputeResolution} from "../src/DisputeResolution.sol";
import {ProductRegistry} from "../src/ProductRegistry.sol";
import {IRoleManager} from "../src/interfaces/IProtocol.sol";

/// @notice Deploys the protocol. Contracts that reference each other are wired with predicted CREATE addresses,
///         which keeps every reference immutable: there is no setter an admin could abuse after deployment.
library ProtocolDeployer {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    struct Protocol {
        RoleManager roles;
        PaymentTokenRegistry tokens;
        FeeManager fees;
        TradeAgreement agreements;
        TradeEscrow escrow;
        ReputationRegistry reputation;
        DisputeResolution disputes;
        ProductRegistry products;
    }

    error WiringMismatch();

    function deploy(address deployer, address admin, uint48 adminDelay, uint16 feeBps, address feeRecipient)
        internal
        returns (Protocol memory p)
    {
        p.roles = new RoleManager(admin, adminDelay);
        IRoleManager roles = IRoleManager(address(p.roles));
        p.tokens = new PaymentTokenRegistry(roles);
        p.fees = new FeeManager(roles, feeBps, feeRecipient);

        uint256 nonce = VM.getNonce(deployer);
        address escrow = VM.computeCreateAddress(deployer, nonce + 1);
        address reputation = VM.computeCreateAddress(deployer, nonce + 2);
        address disputes = VM.computeCreateAddress(deployer, nonce + 3);

        p.agreements = new TradeAgreement(roles, p.tokens, p.fees, TradeEscrow(escrow));
        p.escrow = new TradeEscrow(roles, p.agreements, p.tokens, p.fees, ReputationRegistry(reputation), disputes);
        p.reputation = new ReputationRegistry(address(p.escrow));
        p.disputes = new DisputeResolution(roles, p.agreements, p.escrow);
        p.products = new ProductRegistry(roles, p.agreements);

        if (address(p.escrow) != escrow || address(p.reputation) != reputation || address(p.disputes) != disputes) {
            revert WiringMismatch();
        }
    }
}
