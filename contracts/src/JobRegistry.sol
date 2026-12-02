// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {JobTerms, Terms} from "./JobTerms.sol";

contract JobRegistry {
    enum State { Missing, Open, Funded, Submitted, Verified, Rejected, Paid, Refunded }

    struct TransferRef {
        uint256 chainId;
        bytes32 txHash;
        uint256 logIndex;
    }

    struct Job {
        JobTerms terms;
        address escrow;
        bytes32 termsHash;
        bytes32 reportHash;
        bytes32 checksHash;
        State state;
    }

    error Unauthorized();
    error UnknownJob();
    error InvalidTransition();
    error InvalidEvidence();
    error DeadlinePassed();
    error TransferAlreadyUsed();

    event JobRegistered(bytes32 indexed jobId, address indexed buyer, address indexed provider, address escrow, bytes32 termsHash);
    event FundingRecorded(bytes32 indexed jobId, uint256 chainId, bytes32 txHash, uint256 logIndex);
    event ReportSubmitted(bytes32 indexed jobId, bytes32 indexed reportHash);
    event DeliveryVerified(bytes32 indexed jobId, bytes32 indexed reportHash, bytes32 checksHash);
    event DeliveryRejected(bytes32 indexed jobId, bytes32 indexed reportHash, bytes32 checksHash);
    event SettlementRecorded(bytes32 indexed jobId, bool refunded, uint256 chainId, bytes32 txHash, uint256 logIndex);

    mapping(bytes32 => Job) private jobs;
    mapping(bytes32 => bool) public usedTransfers;

    function register(JobTerms calldata terms, address escrow) external {
        Terms.validate(terms);
        if (msg.sender != terms.buyer) revert Unauthorized();
        if (terms.registry != address(this) || terms.registryChainId != block.chainid) revert Terms.InvalidTerms();
        if (terms.fundBy <= block.timestamp) revert DeadlinePassed();
        if (jobs[terms.jobId].state != State.Missing) revert InvalidTransition();

        bytes32 termsHash = Terms.hash(terms, escrow);
        jobs[terms.jobId] = Job(terms, escrow, termsHash, bytes32(0), bytes32(0), State.Open);
        emit JobRegistered(terms.jobId, terms.buyer, terms.provider, escrow, termsHash);
    }

    function getJob(bytes32 jobId) external view returns (Job memory) {
        return _job(jobId);
    }

    function recordFunding(bytes32 jobId, TransferRef calldata transferRef) external {
        Job storage job = _verifierJob(jobId);
        if (job.escrow == address(0) || job.state != State.Open) revert InvalidTransition();
        if (block.timestamp >= job.terms.deliverBy) revert DeadlinePassed();
        _consumeTransfer(job, transferRef);
        job.state = State.Funded;
        emit FundingRecorded(jobId, transferRef.chainId, transferRef.txHash, transferRef.logIndex);
    }

    function submitReport(bytes32 jobId, bytes32 reportHash) external {
        Job storage job = _job(jobId);
        if (msg.sender != job.terms.provider) revert Unauthorized();
        State expected = job.escrow == address(0) ? State.Open : State.Funded;
        if (job.state != expected) revert InvalidTransition();
        if (block.timestamp > job.terms.deliverBy) revert DeadlinePassed();
        if (reportHash == bytes32(0)) revert InvalidEvidence();

        job.reportHash = reportHash;
        job.state = State.Submitted;
        emit ReportSubmitted(jobId, reportHash);
    }

    function recordDecision(bytes32 jobId, bytes32 reportHash, bytes32 checksHash, bool passed) external {
        Job storage job = _verifierJob(jobId);
        if (job.state != State.Submitted) revert InvalidTransition();
        if (block.timestamp >= job.terms.refundAfter) revert DeadlinePassed();
        if (job.reportHash != reportHash || checksHash == bytes32(0)) revert InvalidEvidence();

        job.checksHash = checksHash;
        job.state = passed ? State.Verified : State.Rejected;
        if (passed) emit DeliveryVerified(jobId, reportHash, checksHash);
        else emit DeliveryRejected(jobId, reportHash, checksHash);
    }

    function recordSettlement(bytes32 jobId, bool refunded, TransferRef calldata transferRef) external {
        Job storage job = _verifierJob(jobId);
        if (refunded) {
            if (job.escrow == address(0) || job.state == State.Paid || job.state == State.Refunded) {
                revert InvalidTransition();
            }
            // Expiry is checked on the payment chain and attested by the verifier.
        } else if (job.state != State.Verified) revert InvalidTransition();

        _consumeTransfer(job, transferRef);
        job.state = refunded ? State.Refunded : State.Paid;
        emit SettlementRecorded(jobId, refunded, transferRef.chainId, transferRef.txHash, transferRef.logIndex);
    }

    function _consumeTransfer(Job storage job, TransferRef calldata transferRef) private {
        if (transferRef.chainId != job.terms.paymentChainId || transferRef.txHash == bytes32(0)) revert InvalidEvidence();
        bytes32 transferId = keccak256(abi.encode(transferRef.chainId, transferRef.txHash, transferRef.logIndex));
        if (usedTransfers[transferId]) revert TransferAlreadyUsed();
        usedTransfers[transferId] = true;
    }

    function _job(bytes32 jobId) private view returns (Job storage job) {
        job = jobs[jobId];
        if (job.state == State.Missing) revert UnknownJob();
    }

    function _verifierJob(bytes32 jobId) private view returns (Job storage job) {
        job = _job(jobId);
        if (msg.sender != job.terms.verifier) revert Unauthorized();
    }
}
