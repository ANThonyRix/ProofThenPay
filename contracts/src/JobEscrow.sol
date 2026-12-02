// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {JobTerms, Terms} from "./JobTerms.sol";

contract JobEscrow is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum State { Open, Released, Refunded }

    error EscrowClosed();
    error ReleaseExpired();
    error RefundTooEarly();
    error InvalidApproval();
    error InsufficientBalance();

    event Released(bytes32 indexed jobId, bytes32 indexed reportHash, bytes32 indexed decisionRef, uint256 amount);
    event Refunded(bytes32 indexed jobId, uint256 amount);
    event ResidualReturned(bytes32 indexed jobId, uint256 amount);

    bytes32 public constant RELEASE_TYPEHASH = keccak256(
        "ReleaseApproval(bytes32 jobId,bytes32 termsHash,bytes32 reportHash,bytes32 decisionRef,uint64 validUntil)"
    );

    bytes32 public immutable jobId;
    bytes32 public immutable termsHash;
    address public immutable buyer;
    address public immutable provider;
    address public immutable verifier;
    IERC20 public immutable token;
    uint256 public immutable principal;
    uint64 public immutable refundAfter;
    State public state;

    constructor(JobTerms memory terms) EIP712("ProofThenPay Escrow", "1") {
        Terms.validate(terms);
        if (terms.paymentChainId != block.chainid || terms.fundBy <= block.timestamp || terms.token.code.length == 0) {
            revert Terms.InvalidTerms();
        }
        jobId = terms.jobId;
        termsHash = Terms.hash(terms, address(this));
        buyer = terms.buyer;
        provider = terms.provider;
        verifier = terms.verifier;
        token = IERC20(terms.token);
        principal = terms.principal;
        refundAfter = terms.refundAfter;
    }

    function releaseDigest(bytes32 reportHash, bytes32 decisionRef, uint64 validUntil) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(RELEASE_TYPEHASH, jobId, termsHash, reportHash, decisionRef, validUntil)));
    }

    function release(bytes32 reportHash, bytes32 decisionRef, uint64 validUntil, bytes calldata signature)
        external nonReentrant
    {
        if (state != State.Open) revert EscrowClosed();
        if (block.timestamp >= refundAfter || block.timestamp > validUntil) revert ReleaseExpired();
        if (
            reportHash == bytes32(0) || decisionRef == bytes32(0)
                || ECDSA.recover(releaseDigest(reportHash, decisionRef, validUntil), signature) != verifier
        ) revert InvalidApproval();
        if (token.balanceOf(address(this)) < principal) revert InsufficientBalance();

        state = State.Released;
        token.safeTransfer(provider, principal);
        emit Released(jobId, reportHash, decisionRef, principal);
    }

    function refundExpired() external nonReentrant {
        if (state != State.Open) revert EscrowClosed();
        if (block.timestamp < refundAfter) revert RefundTooEarly();

        state = State.Refunded;
        uint256 balance = token.balanceOf(address(this));
        if (balance != 0) token.safeTransfer(buyer, balance);
        emit Refunded(jobId, balance);
    }

    function sweepResidual() external nonReentrant {
        if (state == State.Open) revert InvalidApproval();
        uint256 balance = token.balanceOf(address(this));
        if (balance == 0) revert InsufficientBalance();
        token.safeTransfer(buyer, balance);
        emit ResidualReturned(jobId, balance);
    }
}
