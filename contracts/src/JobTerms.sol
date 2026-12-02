// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

struct JobTerms {
    bytes32 jobId;
    address buyer;
    address provider;
    address verifier;
    uint256 registryChainId;
    address registry;
    uint256 paymentChainId;
    address token;
    uint256 principal;
    uint64 fundBy;
    uint64 deliverBy;
    uint64 refundAfter;
    bytes32 inputHash;
    bytes32 verifierVersion;
}

library Terms {
    error InvalidTerms();

    function validate(JobTerms memory terms) internal pure {
        if (
            terms.jobId == bytes32(0) || terms.buyer == address(0) || terms.provider == address(0)
                || terms.verifier == address(0) || terms.registry == address(0) || terms.token == address(0)
                || terms.buyer == terms.provider || terms.buyer == terms.verifier || terms.provider == terms.verifier
                || terms.registryChainId == 0 || terms.paymentChainId == 0 || terms.principal == 0
                || terms.inputHash == bytes32(0) || terms.verifierVersion == bytes32(0) || terms.fundBy >= terms.deliverBy
                || terms.deliverBy >= terms.refundAfter
        ) revert InvalidTerms();
    }

    function hash(JobTerms memory terms, address escrow) internal pure returns (bytes32) {
        return keccak256(abi.encode(terms, escrow));
    }
}
