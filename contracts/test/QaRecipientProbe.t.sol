// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {DemoToken} from "./DemoToken.sol";
import {QaRecipientProbe} from "../src/QaRecipientProbe.sol";
import {Vm} from "./ProofThenPay.t.sol";

contract QaRecipientProbeTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    function testReturnsDirectTransferToFixedRecipient() public {
        DemoToken token = new DemoToken();
        address payer = address(4096);
        address caller = address(4097);
        QaRecipientProbe probe = new QaRecipientProbe(token, payer);
        token.transfer(address(probe), 60000);

        vm.prank(caller);
        probe.refund();
        require(token.balanceOf(payer) == 60000, "unexpected recipient or amount");
        require(token.balanceOf(address(probe)) == 0, "probe retained tokens");
        require(token.balanceOf(caller) == 0, "caller received tokens");

        vm.expectRevert(QaRecipientProbe.EmptyBalance.selector);
        probe.refund();
    }

    function testRejectsMainnet() public {
        DemoToken token = new DemoToken();
        vm.chainId(177);
        vm.expectRevert(QaRecipientProbe.UnsupportedChain.selector);
        new QaRecipientProbe(token, address(4096));
    }
}
