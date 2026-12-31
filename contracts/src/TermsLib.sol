// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Milestone, Terms} from "./Types.sol";

/// @notice EIP-712 struct hashing for trade terms.
library TermsLib {
    bytes32 internal constant MILESTONE_TYPEHASH =
        keccak256("Milestone(bytes32 kind,address attestor,uint128 amount,uint64 deadline)");

    bytes32 internal constant TERMS_TYPEHASH = keccak256(
        "Terms(address buyer,address supplier,address token,uint128 totalAmount,uint16 feeBps,uint32 challengePeriod,uint64 fundingDeadline,uint64 signatureDeadline,address arbitrator,bytes32 documentHash,bytes32 salt,Milestone[] milestones)Milestone(bytes32 kind,address attestor,uint128 amount,uint64 deadline)"
    );

    function hash(Terms calldata t) internal pure returns (bytes32) {
        uint256 n = t.milestones.length;
        bytes32[] memory hashes = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            Milestone calldata m = t.milestones[i];
            hashes[i] = keccak256(abi.encode(MILESTONE_TYPEHASH, m.kind, m.attestor, m.amount, m.deadline));
        }
        // Every field is one static word, so splitting abi.encode and concatenating equals a single abi.encode.
        return keccak256(
            bytes.concat(
                abi.encode(TERMS_TYPEHASH, t.buyer, t.supplier, t.token, t.totalAmount, t.feeBps, t.challengePeriod),
                abi.encode(
                    t.fundingDeadline,
                    t.signatureDeadline,
                    t.arbitrator,
                    t.documentHash,
                    t.salt,
                    keccak256(abi.encodePacked(hashes))
                )
            )
        );
    }
}
