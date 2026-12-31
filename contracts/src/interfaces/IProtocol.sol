// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Milestone, MilestoneStatus, EscrowStatus} from "../Types.sol";

interface IRoleManager {
    function VERIFIER_ROLE() external view returns (bytes32);
    function ARBITRATOR_ROLE() external view returns (bytes32);
    function DISPUTE_MANAGER_ROLE() external view returns (bytes32);
    function TREASURER_ROLE() external view returns (bytes32);
    function hasRole(bytes32 role, address account) external view returns (bool);
    function paused() external view returns (bool);
}

interface IPaymentTokenRegistry {
    function isSupported(address token) external view returns (bool);
}

interface IFeeManager {
    function feeBps() external view returns (uint16);
    function feeRecipient() external view returns (address);
}

interface ITradeAgreement {
    struct Agreement {
        address buyer;
        uint64 fundingDeadline;
        uint32 challengePeriod;
        address supplier;
        uint16 feeBps;
        uint8 milestoneCount;
        address token;
        uint64 finalDeadline;
        address arbitrator;
        uint64 failedAt;
        uint128 totalAmount;
        uint8 nextMilestone;
        bytes32 documentHash;
    }

    struct MilestoneState {
        Milestone terms;
        MilestoneStatus status;
        uint64 attestedAt;
        address attestedBy;
        bytes32 evidenceHash;
    }

    function getAgreement(bytes32 id) external view returns (Agreement memory);
    function getMilestone(bytes32 id, uint256 index) external view returns (MilestoneState memory);
    function parties(bytes32 id) external view returns (address buyer, address supplier);
    function attestMilestone(bytes32 id, uint256 index, bool passed, bytes32 evidenceHash) external;
}

interface ITradeEscrow {
    function statusOf(bytes32 id) external view returns (EscrowStatus);
    function lockForDispute(bytes32 id) external;
    function settleDispute(bytes32 id, uint16 supplierBps) external;
    function settleStatusQuo(bytes32 id) external;
}

interface IReputationRegistry {
    function recordOutcome(
        bytes32 id,
        address buyer,
        address supplier,
        address token,
        uint128 paid,
        EscrowStatus outcome
    ) external;
}
