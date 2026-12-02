// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Single-purpose recipient for the HSP QA contract-address compatibility check.
contract QaRecipientProbe is ReentrancyGuard {
    using SafeERC20 for IERC20;

    error UnsupportedChain();
    error InvalidConfiguration();
    error EmptyBalance();

    IERC20 public immutable TOKEN;
    address public immutable REFUND_TO;

    event ProbeRefunded(address indexed account, uint256 amount);

    constructor(IERC20 token, address refundTo) {
        if (block.chainid != 11155111 && block.chainid != 84532 && block.chainid != 133 && block.chainid != 31337) {
            revert UnsupportedChain();
        }
        if (address(token).code.length == 0 || refundTo == address(0) || refundTo == address(this)) {
            revert InvalidConfiguration();
        }
        TOKEN = token;
        REFUND_TO = refundTo;
    }

    function refund() external nonReentrant {
        uint256 balance = TOKEN.balanceOf(address(this));
        if (balance == 0) revert EmptyBalance();
        TOKEN.safeTransfer(REFUND_TO, balance);
        emit ProbeRefunded(REFUND_TO, balance);
    }
}
