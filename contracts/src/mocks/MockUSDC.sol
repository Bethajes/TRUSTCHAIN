// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @notice Test settlement asset with an open, capped faucet. Never deploy to a mainnet.
contract MockUSDC is ERC20, ERC20Permit {
    uint256 public constant FAUCET_LIMIT = 1_000_000e6;

    error FaucetLimit();

    constructor() ERC20("TrustChain Test USD", "tUSD") ERC20Permit("TrustChain Test USD") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function faucet(uint256 amount) external {
        if (amount > FAUCET_LIMIT) revert FaucetLimit();
        _mint(msg.sender, amount);
    }
}
