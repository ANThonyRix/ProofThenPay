# ProofThenPay implementation and submission plan

- **Hackathon** — HSK Chain Horizon Hackathon · Seoul
- **Track** — Agent Payments & A2A Settlement
- **Original plan date** — November 27, 2026
- **DoraHacks title** — ProofThenPay — Verified Agent Payments on HSK Chain
- **Tagline** — Verify the work. Release the payment.

The plan below records the original scope and milestones. The final section documents the completed QA run. [Live site](https://proofthenpay.vercel.app) · [Demo video](https://proofthenpay.vercel.app/#demo-video) · [Testnet workspace](https://proofthenpay.vercel.app/testnet)

## 1. What we are building

ProofThenPay develops idea 1 from [Variant_project.txt](Variant_project.txt). A buyer agent hires a provider agent for a task with verifiable acceptance criteria. The buyer funds escrow with test USDC through the official HSP Gateway. The provider delivers a result, and a separate verifier checks it against the agreed rules. Escrow pays the provider when the result passes. If the job expires, the buyer can reclaim funds that reached escrow. HSK Chain stores the terms, report hash, decision, and settlement reference.

**MVP scenario.** The provider prepares a machine-readable report for three ERC-20 transfers specified by the buyer. The verifier independently reads the source receipts over RPC and checks completeness, chain, token, sender, recipient, and exact amount. The demo accepts one report and rejects another with one incorrect amount. The report hash identifies the submitted version. The receipt comparison establishes whether the report is correct. The original job plan used HSK testnet source transfers. The public workspace uses Sepolia source references.

**Value for HSK.** This is a reproducible example of selling agent services through HSP with an acceptance rule that judges can independently check against public receipts. The demo shows a payout and a refund with each decision explained. Related projects already cover escrow, delivery, and refunds. [Ecosystem research](HSK.md) · [ProofPay AI](https://github.com/morelucks/proofpay-ai) · [Tollgate](https://github.com/float1122/tollgate) · [BotHire](https://dorahacks.io/build/52117)

**MVP scope.** One job type, one QA token, one delivery per job, two agents, and one verifier. The design covers a single workflow with an optional AI layer for structuring the buyer’s request and explaining the provider’s findings. Deterministic checks handle acceptance, amounts, addresses, and state transitions. An operator approves payment signing and submission separately.

## 2. Hackathon requirements

| Item | Rule and implementation decision |
| --- | --- |
| Official deadline | Registration and submission close **December 3, 2026 at 13:00 KST / 04:00 UTC / 05:00 CET (Berlin)**. The internal deadline is **December 2 at 18:00 CET**. |
| Submission | Submit basic project information, a Git repository, and a demo video in **Track 2**. A pitch deck is optional for online submission. |
| Testnet and mainnet | The initial submission can use HSK testnet `133`. Demo Day finalists deploy to HSK mainnet `177` by the presentation. Winners need mainnet deployment to receive prizes. |
| HSP | Show a real flow through the official Gateway. The organizers allow an HSP QA payment on a supported testnet alongside a working HSK mainnet contract. Identify both networks in the demo. |
| Finals | The finalist list and schedule are expected December 4. Demo Day is December 5. Selected teams outside Korea can present remotely in their assigned time slot. |
| Prizes | The track has 6,000 USDT, split into 3,000, 2,000, and 1,000 USDT for the top three places. The announcement is scheduled for December 6, with payout within 14 business days. |
| KYC | The published Details and Q&A did not specify a separate KYC procedure. Confirm the payout process with the organizers. |

[DoraHacks Details](https://dorahacks.io/hackathon/hskchainseoul/detail) · [Official Q&A, Q18, Q25, Q30, and Q31](https://dorahacks.io/hackathon/hskchainseoul/q&a) · [Tracks](https://dorahacks.io/hackathon/hskchainseoul/tracks)

## 3. First QA check and settlement mode

**Primary mode: HSP-funded escrow.** The HSP guide describes `pay_to` as an EVM address. Test the QA configuration with a small payment to a dedicated test contract that can return the received tokens. The probe works independently of the full product.

1. After IP allowlisting, call `get_chain_config`. Prefer Circle USDC on Ethereum Sepolia if supported. Base Sepolia is an alternative if supplied by HSP. Confirm the chain ID, token address, and protocol. Fund escrow operations with gas on the payment chain and registry operations with HSK on the target HSK network.
2. Deploy the probe on the token’s network, use its address as `pay_to`, and complete both HSP approvals. Check the actual `Transfer`, contract balance, team attribution, `flow_id`, and payment status. Record the quote and received amount separately.
3. Return the funds from the contract and save both transaction hashes. Proceed with escrow when the gateway accepts the address and the incoming transfer and refund are confirmed. The order and `prepare_payment` responses are preliminary checks.

**Fallback mode: pay after acceptance.** If HSP explicitly rejects contract recipients, start payment after the report passes. HSP would pay the provider directly, and the HSK `JobRegistry` would record the terms, decision, and settlement. A rejected job would never create a payment order in that mode. The fallback has no deposit to refund. Name the mode in the code, demo, and submission. Local runs can help debug during a QA outage. Track 2 still requires evidence of the official HSP flow. [HSP guide](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide) · [Faucet Guide](https://dorahacks.io/hackathon/hskchainseoul/testnet-faucet-&-tokens) · [Q&A, Q25 and Q30](https://dorahacks.io/hackathon/hskchainseoul/q&a)

## 4. Escrow architecture

| Component | Responsibility |
| --- | --- |
| Buyer agent | Prepares a job from a request, shows the terms to the operator, publishes the job on HSK, creates the HSP order, and resumes payment checks after interruption. |
| Provider agent | Reads the terms and the allowed transaction references, collects the report, submits `reportHash` to HSK from the provider address, and sends the report to the verifier. |
| `JobRegistry` on HSK | Stores the `jobId`, roles, criteria, payment chain, and escrow address. Accepts the provider’s report hash, verifier decision, and settlement references. Emits events for the evidence page. |
| `JobEscrow` on the payment network | Holds the agreed ERC-20 in one instance per job. Releases the agreed amount to the fixed provider with a valid verifier authorization. After expiry, the escrow returns the balance to the fixed buyer. |
| Verifier | Checks the report through a separate RPC client and reconciles HSP attribution with the token log. Records the decision on HSK and signs a narrowly scoped EIP-712 approval for the exact escrow after a positive decision. |
| Evidence page | Shows the HSP payment, escrow transactions, and HSK registry entries. A judge can review the report, acceptance rules, check results, hashes, and explorer links without a wallet. |

### Job terms and evidence

- The planned `JobTerms` model identifies the `jobId`, `buyer`, `provider`, `verifier`, `registryChainId`, registry address, `paymentChainId`, escrow address, `token`, principal in base units, `fundBy`, `deliverBy`, `refundAfter`, `inputHash`, and `verifierVersion`. Deadlines are strictly ordered. The window after `deliverBy` allows time for the verdict and settlement.
- Deploy `JobRegistry` first. The buyer picks a fresh `jobId`, the parties agree to the terms, and `JobEscrow` is deployed. The constructor computes an immutable `termsHash` from the terms and its own address. The buyer registers the same terms in `JobRegistry`. The payment adapter checks the escrow fields and hash against the registry before payment.
- `inputHash` commits to the source network, requested transfer references, and report schema version in the design. `reportHash` is derived from deterministic serialization. Use stable row ordering, normalized addresses, and decimal strings for integer amounts. Keep a hash test vector in the repository.
- The report hash ties the file to the job. The verifier checks the source receipts and saves each result. Late delivery, extra or missing transfers, and incorrect token, recipient, or amount can cause rejection. An RPC failure calls for a retry before the deadline.

### Settlement and refund flow

1. The buyer registers the terms on `133` or `177`, including the escrow address and network. The provider starts work after funding is confirmed.
2. The Gateway sends a QA payment to the designated `JobEscrow`. The verifier checks team attribution, successful execution, the exact `Transfer` from the agreed payer to escrow, and the balance. The tuple `(paymentChainId, txHash, logIndex)` identifies a transfer uniquely. A deposit after `fundBy` is eligible for refund only.
3. The provider publishes `reportHash`. The verifier checks the report and records `DeliveryVerified` or `DeliveryRejected` on HSK. A release authorization is issued for a positive decision on that job.
4. `ReleaseApproval` binds `jobId`, `termsHash`, `reportHash`, the HSK decision reference, and an expiration time. The reference contains `registryChainId`, `registryAddress`, `txHash`, and `logIndex`. The EIP-712 domain ties the signature to the settlement chain and `JobEscrow` address. Any caller can submit a valid approval. The contract checks the verifier signature, time, balance, and escrow state, then pays the fixed provider the principal once.
5. At `block.timestamp >= refundAfter`, any caller can invoke `refundExpired` for open escrow. The funds go to the fixed buyer. `release` is available up to that boundary. State updates precede the external transfer. A separate operation sends residual funds and late deposits after closure to the buyer. The UI shows the exact refund from escrow. Gateway fees and gas are accounted for separately.
6. The verifier checks the confirmed outgoing transfer and records a payout or refund reference in the HSK registry. `Verified` represents acceptance, and payment status follows the transfer to the provider. A retry should recover the existing receipt for an already recorded result.

**Trust model.** The verifier reads both networks over RPC and signs an attestation. A compromised verifier could incorrectly approve the fixed provider’s payout. The demo shows the verifier’s role and address. The recipient and amount are fixed. Use `SafeERC20` and established EIP-712 and ECDSA implementations. The domain, job scope, and terminal escrow state protect against signature replay. [EIP-712](https://eips.ethereum.org/EIPS/eip-712) · [ERC-3009](https://eips.ethereum.org/EIPS/eip-3009) · [OpenZeppelin SafeERC20](https://docs.openzeppelin.com/contracts/5.x/api/token/erc20#SafeERC20) · [OpenZeppelin cryptography](https://docs.openzeppelin.com/contracts/5.x/api/utils/cryptography)

## 5. HSP QA integration

1. Send the public egress IP of the running environment to HSP Operations and wait for allowlisting. Configure `hsp-agentic-payment` with Streamable HTTP at `https://mcp-qa.hashkeymerchant.com/`. HSP keeps the App Key and App Secret. Fund the test wallet and make any approvals required by the selected protocol.
2. Check the tools `get_chain_config`, `create_order`, `get_order`, `prepare_payment`, `finalize_payment`, `estimate_fee`, `submit_payment`, and `query_payment`. Use the exact `merchant_name` and confirm payer and `pay_to` independently. Price the Cart Mandate in USD and take the corresponding token amount from the quote.
3. Check chain, signing contract, token, recipient, payer, price, quote, and expiry. Show both `token_total_raw` and the human-readable amount. For EIP-3009, sign the returned typed data. Obtain one approval before signing and the second before `submit_payment`. Submit the `payment_mandate_json` from `finalize_payment` unchanged.
4. Save `flow_id`, `payment_request_id`, and team attribution from `query_payment`. For Sepolia QA, `payment-safe` and `payment-finalized` establish attribution when `attribution_verified=true`. Before automatically releasing funds, require two independent RPCs to match the exact timely `Transfer` in a canonical finalized block. After attribution, a `30001` response can use the prior saved attribution for the same order. An explicit HSP rejection stops settlement. Store HSP status and Sepolia finality separately.
5. Resume the existing order after a timeout or process failure. Persist the attempt before submission and block simultaneous sends with the same `jobId`. After expiry or error `30043`, request a fresh quote and both approvals. Before retrying payment, confirm that the previous authorization cannot execute and that the transfer did not occur.

Choose the payment network from the HSP response. Use HSK `133` for development and `177` for Demo Day and prize eligibility. Circle Faucet supplies Sepolia test USDC and the HSK faucet supplies testnet gas. [HSP Guide](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide) · [Faucet Guide](https://dorahacks.io/hackathon/hskchainseoul/testnet-faucet-&-tokens) · [HSK Network Info](https://docs.hskchain.net/docs/Build-on-HashKey-Chain/network-info)

## 6. Implementation and verification

The original stack called for Solidity, Foundry, OpenZeppelin Contracts 5.x, Node.js, TypeScript, and one `viem` RPC client per chain. The plan proposed SQLite for order state and recovery. The prototype uses a responsive evidence view with job status, checks, and links. See the README for the implemented paths and commands. [HSK Developer QuickStart](https://docs.hskchain.net/docs/Developer-QuickStart) · [Foundry](https://www.getfoundry.sh/forge/index.html) · [viem getTransactionReceipt](https://viem.sh/docs/actions/public/getTransactionReceipt) · [viem parseEventLogs](https://viem.sh/docs/contract/parseEventLogs)

| Area | Planned work | Verification |
| --- | --- | --- |
| Contracts | `JobRegistry`, `JobEscrow`, deployment scripts, and one escrow per demo job. | `forge test`, local payout and refund, and explorer inspection. |
| Agents and verifier | Buyer and provider commands, a job schema, report collection, independent validation, and separate role keys. | Correct report, changed amount, unavailable RPC, unauthorized report, and late delivery. |
| HSP integration | MCP client, two approvals, proposed-payment validation, order recovery, and receipt verification. | Official QA run, tampered details, quote expiry, submission timeout, and recovery of the existing order. |
| Web console | Job timeline, check explanations, transaction links, wallet states, and read-only replay. | Open on desktop and mobile in a clean session. Evidence is visible without a wallet. Label recordings, simulations, and live results. |
| Evidence | Sanitized JSON reports, check results, event trails, network details, `flow_id`, and transaction hashes. | Recompute `reportHash`, check the exact transfer log, and read the HSK event. Keep reusable signatures out of exported evidence. |

**Failure cases.** Cover wrong recipient or token, insufficient funding, a malformed report, another verifier’s signature, signature replay against another escrow or network, repeat payout, the exact `refundAfter` boundary, deposits after closure, and HSP timeout recovery. Check that refunds and residuals go to the buyer and that the provider receives exactly the agreed amount.

**Readiness by environment.** Local runs cover payout and refund. The QA run demonstrates real HSP funding and escrow settlement, or a post-acceptance payment in the fallback mode. HSK testnet demonstrates the running registry. HSK mainnet should show a verified registry and actual events for Demo Day. Record each run with its real networks and statuses.

## 7. Original delivery schedule

| Berlin time | Planned work | Done when |
| --- | --- | --- |
| **November 27, evening** | Register on DoraHacks, create the repository, request HSP allowlisting, and choose test wallets. Record the official rules and one job example. | The allowlist request is pending and roles, networks, and the MVP scenario are defined. |
| **November 28** | Test a contract `pay_to` in HSP QA and a return transfer. Build the report validator, schema, and local fixture in parallel. | Record the `flow_id` and incoming and return transfers, or confirm the fallback. Continue shared components if QA access is pending. |
| **November 29** | Implement `JobRegistry`, the settlement flow, both verifier decisions, and HSP order state. | Payout and refund run locally. Tests cover repeated attempts, an incorrect signature, and a mismatched amount. |
| **November 30** | Deploy the registry on `133` and run the complete workflow with two agents and official HSP QA. Collect separate payout and refund scenarios. | Evidence links the HSK event, HSP order, incoming transfer, and outgoing settlement with clear network labels. |
| **December 1** | Finish the evidence page, video, and replay. Test timeout recovery. Prepare the mainnet script and separate HSK gas wallet. | The site, Git, and video open without signing in. Verify the mainnet script and configuration. Deploy to `177` if ready. |
| **December 2 by 18:00 CET** | Submit in Track 2 and check the build, public repository, video, and addresses. | The submission appears on DoraHacks and the commit used for the application is recorded. |
| **December 4–5, if selected** | Check the Demo Day slot. Deploy and verify the registry on `177` if needed. Rehearse showing QA settlement alongside the mainnet event. | Judges have separate mainnet and QA links, and the team is ready for its scheduled slot. |

## 8. Demo and DoraHacks build

### Original demo outline (2:30–3:00)

1. **0:00–0:25.** Show the buyer’s task, three transfer hashes, price, and deadline. Explain the roles of HSP and HSK Chain.
2. **0:25–1:00.** Show the HSP quote, both approvals, `flow_id`, and escrow funding on the payment network. In the fallback mode, show the terms on HSK and defer payment until acceptance. Label any recorded run with its date and status.
3. **1:00–1:50.** Open the accurate report and independent checks. Show `DeliveryVerified` on HSK and the provider’s payment on the escrow network. In the fallback mode, show HSP approval and the direct provider transfer after acceptance.
4. **1:50–2:40.** Change one amount and show the reason for rejection. Use a prepared expired escrow to demonstrate refund, or show the absence of a payment order in the fallback mode. Finish with the evidence page and verification command.

### Submission copy

**Project name**

ProofThenPay — Verified Agent Payments on HSK Chain

**Project links**

[ProofThenPay](https://proofthenpay.vercel.app) · [Interactive replay](https://proofthenpay.vercel.app/#demo) · [Demo video](https://proofthenpay.vercel.app/#demo-video)

**One-line description, escrow mode**

Two agents agree on verifiable delivery terms, fund a task through HSP, and release escrow only after an independent receipt check.

**One-line description, pay-after-verification mode**

Two agents agree on verifiable delivery terms, and the buyer settles through HSP only after the result passes a receipt check recorded on HSK Chain.

**Build structure.** Open with the use case, video, Git, and demo or public replay. Then cover the problem, workflow, AI role, HSP integration, trust model, and deployment status. Give the HSP flow ID, payment chain, funding hash, payout or refund, and HSK events. Include the contract address, repository branch, and test command. Describe the mode used in the verified end-to-end run. [Landed public replay](https://dorahacks.io/build/52115) · [BotHire evidence by network](https://dorahacks.io/build/52117) · [HSK Sentinel Trader build](https://dorahacks.io/build/52137)

**Before submission.** Check registration, track selection, and access to the repository and video in a clean session. Judges should be able to correlate the check result, the HSP payment, and the registry event. Label networks, status, test assets, fixtures, and replays. Explain acceptance, the verifier’s role, and when a refund or declined payment is possible. The initial application can use `133`. Prepare `177` for Demo Day.

### Verified evidence

**November 30, 2026 snapshot.** `JobRegistry` is deployed on HSK testnet `133`. The local replay uses registry chain `31337` and escrow chain `31338`. It shows a payout after three matched ERC-20 transfers and a refund after a rejected report. The local registry records a reference to the corresponding settlement transaction in both cases. [HSK testnet contract](https://testnet-explorer.hskchain.net/address/0x93544cb84a3877b97cd00a7926b9ffa9601e1e7e) · [Local commands](README.md)

**Contract recipient probe.** The official HSP Gateway sent 1.000201 test USDC to `QaRecipientProbe` on Ethereum Sepolia (`11155111`), flow `46f4ded0-7e93-482c-9b46-5ac82342dfed`. HSP confirmed ProofThenPay attribution and returned `payment-safe`. The finalized chain showed the incoming `Transfer`. The probe returned the full amount to the payer and ended with a zero balance. Later Gateway queries returned `30001: payment invalid`. HSP’s `payment-finalized` status remains unconfirmed. [Funding](https://sepolia.etherscan.io/tx/0xaf299ee2c79d46f27ef5c4884c09c0223df0b7ad4e3f6276527ff5141b45fd9f) · [Refund](https://sepolia.etherscan.io/tx/0x808af02193110080eacb26304a3a6ebea2d9be545780ac24afe8eba49d53a6c2)

**JobEscrow end-to-end run, November 30.** HSP QA sent 1.000201 test USDC on Ethereum Sepolia for flow `6432e981-bcc2-4593-9ed3-cc3f5d0eec08`. The verifier checked three test ERC-20 transfers and recorded `DeliveryVerified` on HSK testnet. `JobEscrow` paid 1 test USDC to the provider, returned 0.000201 to the buyer, and entered `Released` with a zero balance. The HSK registry recorded `Paid` with the exact Sepolia `Transfer` reference. [Funding](https://sepolia.etherscan.io/tx/0x887e49b8886a39475af2f370c2e1c5e257e7148d832d3d2dd0aa9decd30e7b95) · [HSK acceptance](https://testnet-explorer.hskchain.net/tx/0x744f5b552a4f35aded49c5199a1ca5b7eb57ab7ece7c4f807afcf71fde3e0707) · [Payout](https://sepolia.etherscan.io/tx/0x499fa91931d2b256576f608ef492eaf56eb6b2ee481ca07b9f4339d885725791) · [Residual return](https://sepolia.etherscan.io/tx/0x97d10d19bbd44f1b4a5ae60a9f32fd46368e4554434ed78d8b98a61ef2b0d506) · [HSK settlement](https://testnet-explorer.hskchain.net/tx/0x2835b4749ebc178a5923ccbaf735df7d011091f7d877e34361931fc2adca4398)

HSP confirmed team attribution and returned `payment-safe`. After the transfer finalized on Sepolia, status queries for both identifiers returned `30001: payment invalid`. The first payout was completed using a manual QA check of the finalized Sepolia receipt. `escrow:qa -- settle` now combines saved HSP attribution with a two-RPC Sepolia finality check. The result for this payment was saved in `funding-verification.json`. The Gateway’s `payment-finalized` status remains unconfirmed. The local replay shows the refund path after a failed report and expiry.
