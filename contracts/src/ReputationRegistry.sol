// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {EscrowStatus} from "./Types.sol";
import {IReputationRegistry} from "./interfaces/IProtocol.sol";

/// @title ReputationRegistry
/// @notice Outcome counters written only by the escrow, plus one rating per party per funded trade.
/// @dev Two colluding wallets can still trade with each other. `uniqueCounterparties` makes that visible;
///      it does not prevent it. See docs/THREAT_MODEL.md.
contract ReputationRegistry is IReputationRegistry {
    struct Reputation {
        uint32 completed;
        uint32 refunded;
        uint32 settled;
        uint32 cancelled;
        uint32 uniqueCounterparties;
        uint32 ratingCount;
        uint64 ratingSum;
    }

    struct Trade {
        address buyer;
        address supplier;
        bool buyerRated;
        bool supplierRated;
    }

    address public immutable escrow;

    mapping(address account => Reputation) private _reputation;
    mapping(address account => mapping(address token => uint256)) public settledVolume;
    mapping(bytes32 id => Trade) public trades;
    mapping(address account => mapping(address counterparty => bool)) public hasTradedWith;

    event OutcomeRecorded(
        bytes32 indexed id,
        address indexed buyer,
        address indexed supplier,
        address token,
        uint128 paid,
        EscrowStatus outcome
    );
    event Rated(bytes32 indexed id, address indexed rater, address indexed subject, uint8 score, bytes32 commentHash);

    error OnlyEscrow();
    error ZeroAddress();
    error OutcomeAlreadyRecorded();
    error InvalidScore();
    error NotRateable();
    error AlreadyRated();

    constructor(address escrow_) {
        if (escrow_ == address(0)) revert ZeroAddress();
        escrow = escrow_;
    }

    function recordOutcome(
        bytes32 id,
        address buyer,
        address supplier,
        address token,
        uint128 paid,
        EscrowStatus outcome
    ) external {
        if (msg.sender != escrow) revert OnlyEscrow();
        emit OutcomeRecorded(id, buyer, supplier, token, paid, outcome);
        if (outcome == EscrowStatus.Cancelled) {
            // Never funded: counted, but not rateable and not a completed relationship.
            ++_reputation[buyer].cancelled;
            ++_reputation[supplier].cancelled;
            return;
        }
        if (trades[id].buyer != address(0)) revert OutcomeAlreadyRecorded();
        trades[id] = Trade(buyer, supplier, false, false);
        _count(buyer, supplier, token, paid, outcome);
        _count(supplier, buyer, token, paid, outcome);
    }

    function _count(address account, address counterparty, address token, uint128 paid, EscrowStatus outcome) private {
        Reputation storage r = _reputation[account];
        if (outcome == EscrowStatus.Completed) ++r.completed;
        else if (outcome == EscrowStatus.Refunded) ++r.refunded;
        else ++r.settled;
        settledVolume[account][token] += paid;
        if (!hasTradedWith[account][counterparty]) {
            hasTradedWith[account][counterparty] = true;
            ++r.uniqueCounterparties;
        }
    }

    /// @notice Rates the counterparty of a closed, funded trade, once.
    function rate(bytes32 id, uint8 score, bytes32 commentHash) external {
        if (score == 0 || score > 5) revert InvalidScore();
        Trade storage t = trades[id];
        address subject;
        if (msg.sender == t.buyer) {
            if (t.buyerRated) revert AlreadyRated();
            t.buyerRated = true;
            subject = t.supplier;
        } else if (msg.sender == t.supplier) {
            if (t.supplierRated) revert AlreadyRated();
            t.supplierRated = true;
            subject = t.buyer;
        } else {
            revert NotRateable();
        }
        Reputation storage r = _reputation[subject];
        ++r.ratingCount;
        r.ratingSum += score;
        emit Rated(id, msg.sender, subject, score, commentHash);
    }

    function reputationOf(address account) external view returns (Reputation memory) {
        return _reputation[account];
    }
}
