// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {
    AccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";

/// @title RoleManager
/// @notice Single source of truth for protocol roles, plus a time-boxed emergency pause.
/// @dev No role can move escrowed funds. The pause expires by itself and has a cooldown, so a compromised pauser
///      can delay settlements but cannot freeze them forever. Withdrawals of credited balances ignore the pause.
contract RoleManager is AccessControlDefaultAdminRules {
    bytes32 public constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");
    bytes32 public constant ARBITRATOR_ROLE = keccak256("ARBITRATOR_ROLE");
    bytes32 public constant DISPUTE_MANAGER_ROLE = keccak256("DISPUTE_MANAGER_ROLE");
    bytes32 public constant TREASURER_ROLE = keccak256("TREASURER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint64 public constant MAX_PAUSE = 7 days;
    uint64 public constant PAUSE_COOLDOWN = 7 days;

    uint64 public pausedUntil;
    uint64 public nextPauseAllowedAt;

    event EmergencyPaused(address indexed by, uint64 until, string reason);
    event EmergencyUnpaused(address indexed by);

    error PauseOnCooldown(uint64 allowedAt);
    error NotPaused();

    constructor(address admin, uint48 adminTransferDelay) AccessControlDefaultAdminRules(adminTransferDelay, admin) {}

    function pause(string calldata reason) external onlyRole(PAUSER_ROLE) {
        if (block.timestamp < nextPauseAllowedAt) revert PauseOnCooldown(nextPauseAllowedAt);
        uint64 until = uint64(block.timestamp) + MAX_PAUSE;
        pausedUntil = until;
        nextPauseAllowedAt = until + PAUSE_COOLDOWN;
        emit EmergencyPaused(msg.sender, until, reason);
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        if (!paused()) revert NotPaused();
        pausedUntil = 0;
        emit EmergencyUnpaused(msg.sender);
    }

    function paused() public view returns (bool) {
        return block.timestamp < pausedUntil;
    }
}
