// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ProtocolAccess} from "./ProtocolAccess.sol";
import {IRoleManager, IPaymentTokenRegistry} from "./interfaces/IProtocol.sol";

/// @title PaymentTokenRegistry
/// @notice Allowlist of settlement assets. Delisting blocks new agreements and funding, never payouts.
contract PaymentTokenRegistry is ProtocolAccess, IPaymentTokenRegistry {
    mapping(address token => bool) public isSupported;

    event PaymentTokenUpdated(address indexed token, bool supported);

    error NotAContract(address token);

    constructor(IRoleManager roles_) ProtocolAccess(roles_) {}

    function setSupported(address token, bool supported) external onlyProtocolRole(roles.TREASURER_ROLE()) {
        if (token.code.length == 0) revert NotAContract(token);
        isSupported[token] = supported;
        emit PaymentTokenUpdated(token, supported);
    }
}
