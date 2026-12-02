// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract DemoToken is ERC20 {
    constructor() ERC20("ProofThenPay Test Token", "tUSDC") {
        _mint(msg.sender, 1_000_000_000);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }
}
