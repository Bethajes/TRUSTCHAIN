// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice One step of a trade. `amount` (gross, in settlement-token units) unlocks once `attestor` passes it.
struct Milestone {
    bytes32 kind;
    address attestor;
    uint128 amount;
    uint64 deadline;
}

/// @notice Commercial terms that both parties sign as EIP-712 typed data. The struct hash is the agreement id.
struct Terms {
    address buyer;
    address supplier;
    address token;
    uint128 totalAmount;
    uint16 feeBps;
    uint32 challengePeriod;
    uint64 fundingDeadline;
    uint64 signatureDeadline;
    address arbitrator;
    bytes32 documentHash;
    bytes32 salt;
    Milestone[] milestones;
}

enum MilestoneStatus {
    Pending,
    Passed,
    Failed
}

enum EscrowStatus {
    None,
    Active,
    Disputed,
    Completed,
    Refunded,
    Settled,
    Cancelled
}
