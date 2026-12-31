// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IRoleManager} from "./interfaces/IProtocol.sol";

/// @notice Shared role and pause checks delegated to the RoleManager.
abstract contract ProtocolAccess {
    IRoleManager public immutable roles;

    error MissingRole(bytes32 role, address account);
    error ProtocolPaused();
    error ZeroAddress();

    constructor(IRoleManager roles_) {
        if (address(roles_) == address(0)) revert ZeroAddress();
        roles = roles_;
    }

    modifier onlyProtocolRole(bytes32 role) {
        _requireRole(role, msg.sender);
        _;
    }

    modifier whenNotPaused() {
        if (roles.paused()) revert ProtocolPaused();
        _;
    }

    function _requireRole(bytes32 role, address account) internal view {
        if (!roles.hasRole(role, account)) revert MissingRole(role, account);
    }
}
