// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {DemoToken} from "./DemoToken.sol";
import {JobEscrow} from "../src/JobEscrow.sol";
import {JobRegistry} from "../src/JobRegistry.sol";
import {JobTerms} from "../src/JobTerms.sol";

interface Vm {
    function addr(uint256 key) external returns (address);
    function sign(uint256 key, bytes32 digest) external returns (uint8, bytes32, bytes32);
    function prank(address caller) external;
    function expectRevert(bytes4 reason) external;
    function warp(uint256 timestamp) external;
    function chainId(uint256 chain) external;
}

contract ProofThenPayTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 private constant REPORT = keccak256("receipt report");
    bytes32 private constant DECISION = keccak256("decision reference");
    uint256 private constant PRINCIPAL = 60_000;
    uint256 private constant VERIFIER_KEY = 44;
    address private constant PROVIDER = address(100);
    address private verifier;
    DemoToken private token;
    JobRegistry private registry;
    JobEscrow private escrow;
    JobTerms private terms;

    function setUp() public {
        verifier = vm.addr(VERIFIER_KEY);
        token = new DemoToken();
        registry = new JobRegistry();
        terms = JobTerms({
            jobId: keccak256("test job"), buyer: address(this), provider: PROVIDER, verifier: verifier,
            registryChainId: block.chainid, registry: address(registry), paymentChainId: block.chainid,
            token: address(token), principal: PRINCIPAL, fundBy: uint64(block.timestamp + 60),
            deliverBy: uint64(block.timestamp + 120), refundAfter: uint64(block.timestamp + 240),
            inputHash: keccak256("input"), verifierVersion: keccak256("v1")
        });
        escrow = new JobEscrow(terms);
        registry.register(terms, address(escrow));
    }

    function testReleasesExactPrincipalAndNoSecondPayment() public {
        token.transfer(address(escrow), PRINCIPAL + 12);
        bytes memory signature = _sign(escrow, VERIFIER_KEY);
        escrow.release(REPORT, DECISION, terms.refundAfter, signature);
        require(token.balanceOf(PROVIDER) == PRINCIPAL, "incorrect payout");
        require(token.balanceOf(address(escrow)) == 12, "incorrect remainder");
        vm.expectRevert(JobEscrow.EscrowClosed.selector);
        escrow.release(REPORT, DECISION, terms.refundAfter, signature);
        escrow.sweepResidual();
        require(token.balanceOf(address(escrow)) == 0, "residue not recovered");
    }

    function testRefundBoundaryAndLateDeposit() public {
        token.transfer(address(escrow), PRINCIPAL);
        bytes memory signature = _sign(escrow, VERIFIER_KEY);
        uint256 beforeRefund = token.balanceOf(address(this));
        vm.expectRevert(JobEscrow.RefundTooEarly.selector);
        escrow.refundExpired();
        vm.warp(terms.refundAfter);
        vm.expectRevert(JobEscrow.ReleaseExpired.selector);
        escrow.release(REPORT, DECISION, terms.refundAfter, signature);
        vm.prank(PROVIDER);
        escrow.refundExpired();
        token.transfer(address(escrow), 10);
        vm.prank(PROVIDER);
        escrow.sweepResidual();
        require(token.balanceOf(address(this)) == beforeRefund + PRINCIPAL, "wrong refund recipient");
        require(token.balanceOf(PROVIDER) == 0, "unexpected provider payment");
    }

    function testReleaseCannotUseWrongSignerOrEscrowOrChain() public {
        token.transfer(address(escrow), PRINCIPAL);
        bytes memory unauthorized = _sign(escrow, 62);
        vm.expectRevert(JobEscrow.InvalidApproval.selector);
        escrow.release(REPORT, DECISION, terms.refundAfter, unauthorized);

        bytes memory signature = _sign(escrow, VERIFIER_KEY);
        JobEscrow second = new JobEscrow(terms);
        token.transfer(address(second), PRINCIPAL);
        vm.expectRevert(JobEscrow.InvalidApproval.selector);
        second.release(REPORT, DECISION, terms.refundAfter, signature);

        vm.chainId(block.chainid + 1);
        vm.expectRevert(JobEscrow.InvalidApproval.selector);
        escrow.release(REPORT, DECISION, terms.refundAfter, signature);
    }

    function testUnderfundedEscrowStaysOpen() public {
        token.transfer(address(escrow), PRINCIPAL - 1);
        bytes memory signature = _sign(escrow, VERIFIER_KEY);
        vm.expectRevert(JobEscrow.InsufficientBalance.selector);
        escrow.release(REPORT, DECISION, terms.refundAfter, signature);
        require(escrow.state() == JobEscrow.State.Open, "failed release closed escrow");
    }

    function testRegistryRejectsWrongRoleAndReusedReceipt() public {
        JobRegistry.TransferRef memory funding = JobRegistry.TransferRef(block.chainid, keccak256("fund"), 0);
        vm.expectRevert(JobRegistry.Unauthorized.selector);
        registry.recordFunding(terms.jobId, funding);
        vm.prank(verifier);
        registry.recordFunding(terms.jobId, funding);
        vm.prank(PROVIDER);
        registry.submitReport(terms.jobId, REPORT);
        vm.prank(verifier);
        registry.recordDecision(terms.jobId, REPORT, keccak256("checks"), true);

        vm.prank(verifier);
        vm.expectRevert(JobRegistry.TransferAlreadyUsed.selector);
        registry.recordSettlement(terms.jobId, false, funding);

        vm.prank(verifier);
        registry.recordSettlement(terms.jobId, false, JobRegistry.TransferRef(block.chainid, DECISION, 0));
        require(registry.getJob(terms.jobId).state == JobRegistry.State.Paid, "settlement missing");
    }

    function testPayAfterVerificationModeCannotPayRejectedJob() public {
        terms.jobId = keccak256("fallback job");
        registry.register(terms, address(0));
        vm.prank(PROVIDER);
        registry.submitReport(terms.jobId, REPORT);
        vm.prank(verifier);
        registry.recordDecision(terms.jobId, REPORT, keccak256("checks"), false);
        vm.prank(verifier);
        vm.expectRevert(JobRegistry.InvalidTransition.selector);
        registry.recordSettlement(terms.jobId, false, JobRegistry.TransferRef(block.chainid, DECISION, 0));
    }

    function _sign(JobEscrow target, uint256 key) private returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, target.releaseDigest(REPORT, DECISION, terms.refundAfter));
        return abi.encodePacked(r, s, v);
    }
}
