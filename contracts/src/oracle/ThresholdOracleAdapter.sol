// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ProtocolAccess} from "../ProtocolAccess.sol";
import {IRoleManager, ITradeAgreement} from "../interfaces/IProtocol.sol";

/// @title ThresholdOracleAdapter
/// @notice Lets M of N independent reporters act as one milestone attestor.
/// @dev Integration pattern for any oracle: the adapter holds VERIFIER_ROLE and is named as attestor in the signed
///      terms. Adapters are replaced by deploying a new one, never by changing the escrow. The reporter set is fixed
///      at deployment so it cannot be swapped underneath a signed agreement.
contract ThresholdOracleAdapter is ProtocolAccess {
    ITradeAgreement public immutable agreements;
    uint256 public immutable threshold;
    uint256 public immutable reporterCount;

    mapping(address => bool) public isReporter;
    mapping(bytes32 reportId => uint256) public reportCount;
    mapping(bytes32 reportId => mapping(address reporter => bool)) public hasReported;

    event Reported(
        bytes32 indexed agreementId, uint256 indexed index, address indexed reporter, bool passed, bytes32 dataHash
    );

    error NotReporter();
    error AlreadyReported();
    error InvalidConfig();

    constructor(IRoleManager roles_, ITradeAgreement agreements_, address[] memory reporters, uint256 threshold_)
        ProtocolAccess(roles_)
    {
        if (address(agreements_) == address(0)) revert ZeroAddress();
        if (threshold_ == 0 || threshold_ > reporters.length) revert InvalidConfig();
        for (uint256 i; i < reporters.length; ++i) {
            if (reporters[i] == address(0) || isReporter[reporters[i]]) revert InvalidConfig();
            isReporter[reporters[i]] = true;
        }
        agreements = agreements_;
        threshold = threshold_;
        reporterCount = reporters.length;
    }

    /// @notice Reports count only towards the identical claim (same milestone, result and data hash).
    function report(bytes32 agreementId, uint256 index, bool passed, bytes32 dataHash) external {
        if (!isReporter[msg.sender]) revert NotReporter();
        bytes32 reportId = keccak256(abi.encode(agreementId, index, passed, dataHash));
        if (hasReported[reportId][msg.sender]) revert AlreadyReported();
        hasReported[reportId][msg.sender] = true;
        uint256 count = ++reportCount[reportId];
        emit Reported(agreementId, index, msg.sender, passed, dataHash);
        if (count == threshold) agreements.attestMilestone(agreementId, index, passed, dataHash);
    }
}
