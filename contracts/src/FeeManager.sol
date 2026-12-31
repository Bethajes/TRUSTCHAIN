// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ProtocolAccess} from "./ProtocolAccess.sol";
import {IRoleManager, IFeeManager} from "./interfaces/IProtocol.sol";

/// @title FeeManager
/// @notice Protocol fee, hard-capped at 2%. Each agreement fixes the fee both parties signed.
contract FeeManager is ProtocolAccess, IFeeManager {
    uint16 public constant MAX_FEE_BPS = 200;

    uint16 public feeBps;
    address public feeRecipient;

    event FeeUpdated(uint16 feeBps, address indexed recipient);

    error FeeTooHigh(uint16 feeBps);

    constructor(IRoleManager roles_, uint16 feeBps_, address recipient) ProtocolAccess(roles_) {
        _set(feeBps_, recipient);
    }

    function setFee(uint16 feeBps_, address recipient) external onlyProtocolRole(roles.TREASURER_ROLE()) {
        _set(feeBps_, recipient);
    }

    function _set(uint16 feeBps_, address recipient) private {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh(feeBps_);
        if (recipient == address(0)) revert ZeroAddress();
        feeBps = feeBps_;
        feeRecipient = recipient;
        emit FeeUpdated(feeBps_, recipient);
    }
}
