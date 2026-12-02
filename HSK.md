# HSK Chain Horizon Hackathon · Seoul

Research as of November 27, 2026, updated after reading the DoraHacks pages directly with Scrapling. Team deadlines use Berlin time. UsageClearing was an early concept evaluated during this research. [ProofThenPay.md](ProofThenPay.md) documents the project selected for submission.

## Initial recommendation

**Track 2 — Agent Payments & A2A Settlement. UsageClearing for HSP.** A buyer and provider reconcile signed records of paid API usage. The buyer settles the matching entries in one HSP payment per billing window. The receipt shows which entries were paid and lists duplicates and discrepancies. A contract on HSK Chain mainnet records the approved batch hash, amount, and settlement reference.

This would give data and AI tool providers a reusable example of selling to agents with an auditable payment history. The MVP targets one API, one pair of agents, one stablecoin, and one contract. The November 27–28 milestone was to obtain HSP QA IP allowlisting, get a `flow_id`, and send a small test USDC payment through the official Gateway. The organizers allow an HSP QA settlement alongside an HSK mainnet contract. [DoraHacks Q&A, Q25 and Q30](https://dorahacks.io/hackathon/hskchainseoul/q&a)

## 1. Hackathon rules

| Item | Findings |
| --- | --- |
| Organizer and theme | HSK Chain, with Pentabase as the event partner. The Seoul edition focuses on AI agents and on-chain finance. |
| Start | November 20, 2026. Development and submissions take place online. |
| Registration and submission deadline | **December 3, 2026, 13:00 KST / 04:00 UTC / 05:00 CET (Berlin)** for both. |
| Selection and finals | The finalist list and schedule are expected December 4. Demo Day is December 5 in Seoul, 11:00–19:30 KST. The organizers prioritize in-person teams and offer scheduled remote presentations. |
| Prizes | **12,000 USDT**, with 6,000 USDT per track. First, second, and third place in each track receive 3,000, 2,000, and 1,000 USDT. The planned announcement is December 6, with payment within 14 business days of the announcement. The rules reviewed leave the payout network unspecified. |
| Eligibility | Individuals and teams from any country or region can register free on DoraHacks. The Q&A gives no upper limit for team size. |
| KYC | The starting brief listed KYC as required. The published Seoul Details and Q&A did not specify a separate identity verification step or form. Confirm any payout-related KYC with the organizers. |
| Submission | Build an original project or improve an existing project during the hackathon. The online submission requires basic project information, a Git repository, and a demo video. Q31 says a pitch deck is optional for online submission. Q26 allows a project to enter both tracks and a team to submit two projects. The UsageClearing proposal targets the payments track. |
| Mainnet | HSK testnet is eligible for the initial submission under Q18. Demo Day finalists deploy on HSK mainnet `177`. Winners need mainnet deployment to receive prizes. Q25 and Q30 allow HSP QA payments alongside a registry on `177`. |
| Judging | Demo Day selection considers completeness, technical maturity, and novelty. Official products and frameworks may earn additional points. Track 1 emphasizes functionality over profitability and has no minimum trade count under Q27–Q28. The published rules leave scoring weights and presentation length unspecified. |

See the [official Details](https://dorahacks.io/hackathon/hskchainseoul/detail), [official Q&A](https://dorahacks.io/hackathon/hskchainseoul/q&a), [organizer announcement on Luma](https://luma.com/mwn8lt3q?locale=ko), and [Demo Day on Luma](https://luma.com/oq14bltn).

The Faucet Guide describes a path for winning teams to migrate to mainnet after the hackathon. The Details page separately requires a mainnet deployment for Demo Day finalists. Plan to have the `177` deployment and explorer links ready for the presentation. A team with a stable contract and enough mainnet gas can deploy before submitting. [Details](https://dorahacks.io/hackathon/hskchainseoul/detail) · [Faucet Guide](https://dorahacks.io/hackathon/hskchainseoul/testnet-faucet-&-tokens)

Ask the organizers about payout KYC, the payout network, and the exact time for a remote presentation after selection. Use **Ask Question** to contact them and **Q&A** to read published answers. [Ask Question](https://dorahacks.io/hackathon/hskchainseoul/qa) · [Q&A](https://dorahacks.io/hackathon/hskchainseoul/q&a) · [Technical Telegram group](https://t.me/+o8jNDBE_cf44NWFl)

### Tracks

| Track | What to build | What to demonstrate |
| --- | --- | --- |
| **1. AI Agent Trading** | An agent uses market and on-chain data to identify and execute trades on a DEX such as HSKSwap. The announcement mentions spreads, arbitrage, position management, and stop losses. | Show the signal source, quote, agent decision, swap, and a trade refused by a limit. Show positions, P&L, and risk settings in the interface. Q28 emphasizes functionality. |
| **2. Agent Payments & A2A Settlement** | Agents agree to payment terms, construct a Payment Mandate, sign through a wallet, and settle through the official HSP Gateway. | Show two agents with clear roles, a real HSP flow ID, an explorer receipt, and a case where the agent should decline payment. |

[Organizer track descriptions](https://luma.com/mwn8lt3q?locale=ko) · [DoraHacks Tracks](https://dorahacks.io/hackathon/hskchainseoul/tracks)

## 2. Developing on HSK Chain

HSK Chain, also known as HashKey Chain, is a public EVM-compatible Ethereum Layer 2 built on the OP Stack by the HashKey Group ecosystem. It focuses on institutional finance, real-world asset tokenization, stablecoins, and DeFi. HSK is the native gas token on the L2 and also has an ERC-20 representation on Ethereum. HashKey announced collaboration with Base in November and confirmed that HSK Chain would continue to operate independently. The Seoul hackathon targets HSK Chain. [HSK Chain documentation](https://docs.hskchain.net/) · [Optimism registry](https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/hashkeychain.toml) · [HashKey Group announcement](https://group.hashkey.com/zh/hsk-chain-and-base-collaborate-to-connect-asias-premier-onchain-asset-with-global-liquidity/)

| Setting | Mainnet | Testnet |
| --- | --- | --- |
| Chain ID | `177` (`0xb1`) | `133` (`0x85`) |
| RPC | `https://mainnet.hsk.xyz` | `https://testnet.hsk.xyz` |
| Gas | HSK | Test HSK |
| Explorer | [Blockscout](https://hsk.blockscout.com) | [HSK Testnet Explorer](https://testnet-explorer.hskchain.net) |
| Funding | HSK on `177` pays for deployment. Fund the payment wallet separately with the asset configured in HSP. | Use the [HSK Faucet](https://faucet.hskchain.net/) or the official Sepolia testnet bridge for gas. Check test USDC availability separately. |

[Network settings](https://docs.hskchain.net/docs/Build-on-HashKey-Chain/network-info) · [Faucets](https://docs.hskchain.net/docs/Build-on-HashKey-Chain/Tools/Faucet) · [Wallet](https://docs.hskchain.net/docs/Build-on-HashKey-Chain/Tools/Wallet)

### Tokens for the prototype

| Network | Asset | Published contract address |
| --- | --- | --- |
| HSK mainnet `177` | Bridged USDC, 6 decimals. Merchant API lists EIP-3009. | `0x054ed45810DbBAb8B27668922D110669c9D88D0a` |
| HSK mainnet `177` | USDT, 6 decimals. Merchant API lists Permit2. | `0xf1b50ed67a9e2cc94ad3c477779e2d4cbfff9029` |
| HSK mainnet `177` | WHSK, wrapped HSK for DEX use. | `0xB210D2120d57b758EE163cFfb43e73728c471Cf1` |
| HSK testnet `133` | Test USDC, 6 decimals, listed in Merchant API. | `0x79AEc4EeA31D50792F61D1Ca0733C18c89524C9e` |
| Ethereum Sepolia `11155111` | Test USDC from the recommended Circle Faucet. | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |

For HSP QA, start with Circle USDC on Ethereum Sepolia if `get_chain_config` confirms the chain, token, and protocol. BotHire and Landed also show QA payments on Base Sepolia. Check the configuration before funding a wallet. Use the HSK Faucet for gas on chain `133`. Circle Faucet supplies test USDC on the network you select. [Token Contracts](https://docs.hskchain.net/docs/Build-on-HashKey-Chain/Token-Contracts) · [Circle Faucet](https://faucet.circle.com/) · [DoraHacks Faucet & Tokens](https://dorahacks.io/hackathon/hskchainseoul/testnet-faucet-&-tokens) · [BotHire](https://dorahacks.io/build/52117) · [Landed](https://dorahacks.io/build/52115)

### Suggested dApp development workflow

1. **Contracts.** Use Solidity and Foundry, or use Hardhat or Remix. Run unit tests locally with Anvil, deploy on `133`, and test with two wallets. The small registry in section 5 needs a single contract and does not require a token or proxy.
2. **Frontend.** The original proposal used React and TypeScript with `viem` for RPC and `wagmi` for wallets. Configure both networks. Before signing, check the chain, wallet role, target contract, and transaction parameters. Make the public receipt accessible without a wallet.
3. **Server.** Use Node.js, TypeScript, and SQLite for the prototype. Agents exchange structured requests. The server-side HSP adapter validates order details before asking for a signature. Keep QA and mainnet configurations separate, including registry and payment chains.
4. **Mainnet.** Fund a dedicated HSK deployment wallet, check RPC and contract addresses, deploy on `177`, verify the source in Blockscout, and run the workflow. Save the address, deployment hash, and operation hash. Document both networks in the README when the registry and settlement use different chains.

Check the tools from PowerShell without sending transactions:

```powershell
cast chain-id --rpc-url https://testnet.hsk.xyz
cast chain-id --rpc-url https://mainnet.hsk.xyz
forge test
```

The expected chain IDs are `133` and `177`. The following example assumes a project-specific `script/Deploy.s.sol:Deploy` script and Foundry keystore accounts named `hsk-test` and `hsk-deployer`:

```powershell
forge script script/Deploy.s.sol:Deploy --rpc-url https://testnet.hsk.xyz --account hsk-test --broadcast
forge script script/Deploy.s.sol:Deploy --rpc-url https://mainnet.hsk.xyz --account hsk-deployer
forge script script/Deploy.s.sol:Deploy --rpc-url https://mainnet.hsk.xyz --account hsk-deployer --broadcast
```

The second command simulates the mainnet deployment. After the third, verify the contract in Blockscout with the same compiler settings and constructor arguments. Use separate keys for deployment and payment. [Developer QuickStart](https://docs.hskchain.net/docs/Developer-QuickStart) · [Foundry deployment and verification](https://www.getfoundry.sh/guides/index.html) · [HSK Chain block explorer](https://docs.hskchain.net/docs/Build-on-HashKey-Chain/Tools/Explorer)

## 3. Integrating HSP

**HSP (HashKey Settlement Platform)** provides HashKey’s payment infrastructure. The seller supplies the payment terms, the payer checks the terms and prepares a mandate, and the wallet signs the authorization. The Gateway verifies and settles the payment. The Cart Mandate specifies the order. The Payment Mandate authorizes payment. Integrations can use x402 as an HTTP payment request format. The official Gateway flow is the evidence of HSP usage for this track. [Track rules](https://luma.com/mwn8lt3q?locale=ko) · [HashFans Merchant API](https://hashfans.io/assets/merchant-docs-all-in-one.pdf)

1. **Get QA access.** Send the agent environment’s public egress IP to HSP Operations for allowlisting. The QA MCP server uses Streamable HTTP at `https://mcp-qa.hashkeymerchant.com/` under the `hsp-agentic-payment` configuration key. HSP holds the App Key and App Secret. The guide lists eight tools: `get_chain_config`, `create_order`, `get_order`, `prepare_payment`, `finalize_payment`, `estimate_fee`, `submit_payment`, and `query_payment`. Q29 confirms the same server and October 30, 2026 guide revision for Seoul. [HSP Agentic Payment Guide](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide) · [Q&A](https://dorahacks.io/hackathon/hskchainseoul/q&a)
2. **Prepare the wallet and order.** Read the chain, token, decimals, and protocol from `get_chain_config`. Fund the wallet and perform any required approvals. Use the exact team `merchant_name` and confirm the payer address and provider `pay_to`. `create_order` accepts a Cart Mandate priced in USD. `prepare_payment` returns a quote and EIP-712 data. Show the service price and authorization total separately. Read `token_total_raw` from the quote and check the token, network, addresses, expiry, and fee. [HSP guide, sections 5–7](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide)
3. **Separate signing and submission.** Show the addresses and amount before each confirmation. Sign the returned `eip712` data, pass the signature and returned fields to `finalize_payment`, obtain the second confirmation, then send the exact `payment_mandate_json` to `submit_payment`. The quote lasts five minutes, with the exact expiry in `quote_expires_at`. Request a new quote and signature after expiry or error `30043`. [HSP guide, section 7](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide)
4. **Reconcile Gateway and RPC data.** Save `flow_id` and `payment_request_id`. Use the same `expected_merchant_name` with `query_payment` and check `attribution_verified`. `payment-safe` indicates inclusion with partial confirmations. `payment-finalized` indicates final confirmation. Resume checking the existing order when the result is uncertain. Before recording the final receipt, check the status and the exact `Transfer`, including chain, token, sender, recipient, amount, and log index. Preserve original statuses in the MCP and Merchant API adapters because the two interfaces use different status names. [HSP guide, section 8](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide) · [Merchant API](https://hashfans.io/assets/merchant-docs-all-in-one.pdf)

HashFans is the official resource and support portal. Use the DoraHacks QA guide for the hackathon MVP and the Merchant API documentation for a separate merchant integration. [HashFans](https://hashfans.io/) · [HashFans Docs](https://hashfans.io/docs) · [Developer one-pager](https://hashfans.io/dev-onepager) · [HSP Merchant API](https://hashkey-merchant.github.io/en/index.html#/)

## 4. Ecosystem and related projects

### Existing ecosystem resources

| Project or resource | What it does |
| --- | --- |
| HSKSwap | The organizers use this DEX as an AI Agent Trading example. It provides quotes and swap execution. [HSKSwap](https://app.hskswap.com/) · [Track rules](https://luma.com/mwn8lt3q?locale=ko) |
| HSP / HashKey Merchant | Payment mandates, checkout, gateway integration, and settlement status for supported assets and chains. [Documentation](https://hashfans.io/assets/merchant-docs-all-in-one.pdf) |
| Morpho and Base | HashKey announced work on permissioned lending with Morpho and plans to use HSK Chain and Base for tokenized assets. Verify the availability of each individual market. [HashKey Group](https://group.hashkey.com/zh/hsk-chain-and-base-collaborate-to-connect-asias-premier-onchain-asset-with-global-liquidity/) |
| HashKey Chain Eco Lab | Documentation, AgentKit, open staking interfaces, and archives for Taiyi Seoul 2025 and Taichu Hong Kong 2024. Application Developments includes grant requests and deployment questions. [GitHub organization](https://github.com/HashkeyHSK) · [Application Developments](https://github.com/orgs/HashkeyHSK/discussions/categories/application-developments) · [Taiyi Seoul](https://github.com/HashkeyHSK/2025-Hackathon-Taiyi-Seoul) · [Taichu Hong Kong](https://github.com/HashkeyHSK/2024-Hackerhouse-Taichu-HongKong) |

[Ecosystem directory](https://hskchain.net/ecosystems) · [Official HSK Chain account](https://x.com/HSKChain) · [HSK Chain Telegram news](https://t.me/s/hashkeyhsk)

### Projects from the Seoul edition

This sample came from public repositories and three DoraHacks build pages. The Builds tab said submissions were under organizer review when the research was conducted. The teams’ READMEs establish the Seoul connection for most of the other projects. Deployments and test results are reported as described by the teams. [Seoul Builds](https://dorahacks.io/hackathon/hskchainseoul/build)

| Area | Related projects | What the teams showed or claimed |
| --- | --- | --- |
| Escrow and delivery verification | [ProofPay AI](https://github.com/morelucks/proofpay-ai), [HSK Payment Agent](https://github.com/catalysdrop/hsk-escrow), [Tollgate](https://github.com/float1122/tollgate), [HSKAgentSettle](https://github.com/tungdeptrai07/hsk-agent-settle) | Per-task payments, escrow deposits, delivery checks and proofs, disputes, or refunds. |
| Spending policies and delegation | [Leash](https://github.com/Tharun2075/leash), [AgentMandate](https://github.com/kustantograndius/agentmandate-hsk), [AgentVault](https://github.com/dropjoin/agentvault-hsk), [Nod](https://github.com/aagneye/nod) | Daily and per-transaction limits, allowed recipients, delegated access revocation, wallet approval, and receipts. |
| Single-use HSP mandates and settlement checks | [VeriSettle](https://github.com/testnetFDN/verisettle), [AgentSettle mini](https://github.com/Ariqbagus/agentsettle-mini), [MandateRail HSP](https://github.com/cocvn157/mandaterail-hsp), [BotHire](https://dorahacks.io/build/52117) | Binding terms, replay protection, settlement attestations, and purchasing an API response or a service. Gateway and mainnet implementations vary. |
| Recurring and industry-specific payments | [MandatePay](https://github.com/masboyalexandria/mandatepay), [CareMandate](https://github.com/swiftbotlabs/caremandate), [SignOff](https://github.com/Youngkwon-Lee/hsk-signoff), [Landed](https://dorahacks.io/build/52115) | Scheduled payments, payment for a verified visit or expert session, and flight-delay payouts with duplicate-claim protection. |
| Trading, limits, and arbitrage | [Clodds HSK](https://github.com/GETOfinance/Clodds-HSK), [Leash for HSK Chain](https://github.com/SuperPhant/leash-hsk), [SpreadPilot](https://github.com/z121245017-ai/spreadpilot-hsk), [Backstop](https://github.com/Savage27z/Backstop), [HSK Sentinel Trader](https://dorahacks.io/build/52137) | Conversational trading, on-chain limits, price spreads across venues, TWAP, strategy comparison, and an operator bond covering initial losses. |

### Earlier editions and adjacent products

- The India edition’s payments track winners included **All Agent ID**, **PawProof**, and **InvoiceGuard**. The announcement confirms InvoiceGuard’s placement. Its implementation details were unavailable for review. Invoice verification alone would make a weak novelty claim. [HSK Chain announcement](https://t.me/s/hashkeyhsk) · [InvoiceGuard build](https://dorahacks.io/build/50874)
- **AllScale Agentic Commerce Gateway** shows trade-request verification and settlement on HashKey Chain. **Kembali** implements escrow with delivery or refund. **FlowLink** shows a payment layer and transaction monitoring. Together these projects cover much of the general checkout and escrow space. [AllScale](https://github.com/slucifersz/Allscale-Agentic-Commerce-Gateway) · [Kembali](https://github.com/PugarHuda/kembali) · [FlowLink](https://github.com/AkakpoErnest/FlowLink)
- The wider ecosystem includes batch x402 payments and agent receipt specifications. UsageClearing’s proposed distinction is **two-sided reconciliation before a single real HSP settlement**, with duplicates and disputed entries excluded and an inclusion proof for any billed entry. That full workflow did not appear in the Seoul sample reviewed. [Batch Payments for Agents](https://docs.spraay.app/bpa/1.0/) · [OpenAgentPay Agent Payment Receipt](https://github.com/alokemajumder/OpenAgentPay/blob/main/specs/receipt.md)

## 5. UsageClearing MVP design

### User and example

A team runs a market analysis agent that buys quotes or short market summaries from a provider agent. Each accepted response produces a signed usage receipt. The provider closes a short billing window and issues a batch. The buyer reconciles it with its confirmed requests. If the buyer finds discrepancies, the provider confirms the corrected batch. A judge can inspect an accepted entry and see why it was included.

The demo has three confirmed calls at `USD 0.02` each, a duplicate `requestId`, and a `USD 0.03` entry with no matching buyer receipt. The three accepted entries total **`USD 0.06`** and generate **one HSP QA payment in test USDC**. Show the duplicate and discrepancy separately. Present the service subtotal, final HSP authorization, token transfer, and registry transaction as distinct records. Set the actual order size after checking the Gateway’s terms.

### Components and trust assumptions

| Component | MVP responsibilities |
| --- | --- |
| Provider agent | Returns the result and signs the `requestId`, `serviceId`, participants, chain, token, price in base units, `resultHash`, timestamp, and expiry. Publishes the entries at the end of the window. |
| Buyer agent | Forms structured requests, stores accepted results, and signs a receipt with the same `requestId` and `resultHash`. Reconciles both records and proposes the batch. The LLM helps formulate the request and explain discrepancies. The validator and wallet determine payable entries. |
| Reconciliation and settlement queue | Checks signatures, billing window, price, currency, and uniqueness. Filters and reserves entries in one database transaction. Flags repeat IDs with changed content. Sorts accepted entries by stable ID, computes the Merkle root and amount, and collects the provider’s signature. The buyer approves a mandate for the final total. |
| HSP adapter | Creates one Cart Mandate per agreed batch, with a stable order identifier where supported. Checks `prepare_payment`, requests confirmation before signing and again before submission, and resumes status checks on the existing order after a timeout. |
| `UsageBatchRegistry` on `177` | Accepts a `batchId`, root, amount, token, parties, and settlement reference from an authorized recorder. The reference contains a chain ID, `txHash`, and transfer log index. Records each batch and transfer once. Settlement funds stay outside the registry. |
| Receipt page | Shows the settled batch, excluded entries, original HSP status, payment link, and HSK entry. Each accepted entry gets a Merkle inclusion proof. The JSON export lets judges recalculate the root and total and check the transfer independently. |

**Verifiable guarantees.** A stable `batchId` identifies a participant pair and billing window even if individual entries change. Deduplication by `requestId` spans windows. If submission is uncertain, the batch stays pending and the existing mandate remains the sole attempt under review. Authenticate webhooks, if used, and reconcile them with a status query. Register the batch after checking a terminal status and the corresponding transfer. A Merkle proof establishes inclusion in the published batch. The `Transfer` event establishes payment. The registry stores the recorder’s attestation. External API, Gateway, and cross-chain proof checks run outside the EVM.

**Why this fits HashKey.** The workflow gives HSP a reproducible B2B use case. The provider can see which requests were paid, and the buyer can trace how the amount was calculated. Other teams can reuse the integration for data, inference, or tools. Measure accepted entries per payment and count discrepancies excluded before settlement. Compare observed fees, including the registry transaction, before making cost claims.

**First-version scope.** One provider, one buyer, one token, one window, and one price. The agent reconciles entries and prepares payment. Under the HSP QA flow, a user approves signing and submission separately. Publish hashes, addresses, and settlement data on-chain. Keep API responses, prompts, and operating data off-chain. Postpaid billing relies on provider trust within a short window and a low limit on unpaid requests. [HSP QA guide](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide)

### Two-minute demo plan

1. **0:00–0:20.** Show a buyer agent requesting three responses and the signed usage receipt for each response.
2. **0:20–0:50.** Show reconciliation finding a duplicate and an unconfirmed entry. Display the three accepted items, reasons for exclusions, and the `USD 0.06` subtotal or actual test amount.
3. **0:50–1:25.** Show the HSP quote, separate signature and submission approvals, `flow_id`, and original status. Use a labeled recording of a completed QA payment if finality takes longer than the presentation slot.
4. **1:25–2:00.** Open the QA transfer and the separate HSK registry event. Use the `177` registry for the final presentation. Expand an inclusion proof. Repeating the same batch should show the original `flow_id` and zero new charges. End with **three confirmed calls and one HSP payment**.

### Alternative ideas

| Idea | Differentiation and implementation cost |
| --- | --- |
| **HSP Settlement Replay**, Track 2 | A small recovery adapter that finds an existing HSP order and reconciles it with the chain after a worker crash or a dropped callback. Demo a disconnected submission and recover the same receipt without a second charge. Leash and CareMandate have related protections. A reproducible failure, independent verification, and an installable adapter would differentiate the entry. [Leash](https://github.com/Tharun2075/leash) · [CareMandate](https://github.com/swiftbotlabs/caremandate) |
| **Trader with execution cost controls**, Track 1 | Rebalance on HSKSwap. Choose trade size and timing from expected price impact and compare quote to execution on a real swap. The demo requires a liquid pool and a small, safe trade. Arbitrage, TWAP, and general risk dashboards already appear in other builds. Compare execution costs on one measurable rebalance. [SpreadPilot](https://github.com/z121245017-ai/spreadpilot-hsk) · [Clodds HSK](https://github.com/GETOfinance/Clodds-HSK) |

### Evaluation of the three Gemini proposals

The comparison in `Variant_project.txt` considers track fit, differentiation, and workload before the deadline.

| Idea | What to keep | What limits the original proposal |
| --- | --- | --- |
| **1. A2A Escrow & SLA Verifier** | Verify the service before releasing payment. Match `requestId` and `resultHash` and check the parties’ signatures, deadline, and agreed price. | Several teams already offer escrow, delivery verification, and refunds. A hash establishes data integrity, and a schema establishes format. Model output needs an independent correctness rule. EIP-3009 authorizes transfers. Refund logic must match the Gateway flow. [ProofPay AI](https://github.com/morelucks/proofpay-ai) · [Tollgate](https://github.com/float1122/tollgate) · [Kembali](https://github.com/PugarHuda/kembali) |
| **2. SpendGuard** | Apply limits and validate payment details before requesting a signature. Those checks would also help the HSP adapter. | Leash and AgentVault cover similar ground. Policy is effective when the signer or execution contract enforces it for every transaction. [Leash](https://github.com/Tharun2075/leash) · [AgentVault](https://github.com/dropjoin/agentvault-hsk) |
| **3. Autonomous DeFi Sentinel & Yield Router** | Buy an independent signal that changes the trading decision. Show the change with two runs against the same quote. | The demo needs a dependable signal, a real payment, an HSKSwap transaction, and a measurable effect after fees. Several projects have similar trading and risk features. [Clodds HSK](https://github.com/GETOfinance/Clodds-HSK) · [SpreadPilot](https://github.com/z121245017-ai/spreadpilot-hsk) |

**Original recommendation.** UsageClearing adapted idea 1 by keeping payment tied to confirmed work. Reconciling the batch before settlement drops the example subtotal from `USD 0.11` to `USD 0.06` after removing a `USD 0.02` duplicate and a `USD 0.03` unconfirmed entry. A judge can follow one real HSP QA settlement and a separate HSK receipt. [Track description](https://dorahacks.io/hackathon/hskchainseoul/tracks) · [Q&A about QA payments](https://dorahacks.io/hackathon/hskchainseoul/q&a)

## 6. Submission schedule and checklist

| Berlin date | Delivery target |
| --- | --- |
| **November 27–28** | Register, clarify payout KYC, send the egress IP to HSP Operations, verify QA access, and choose a supported test USDC token from `get_chain_config`. Capture the `flow_id` and a verifiable transaction hash for the small payment. |
| **November 29** | Set up both agents, one API, signed receipts, reconciliation for one window, and handling for duplicates and discrepancies. Build and test the contract and run the complete test workflow. |
| **November 30** | Run reconciliation with an actual HSP QA payment. Verify the HSK testnet registry and check the links between the batch, flow ID, and QA transfer. Deploy on `177` early if the contract is stable and HSK is available for gas. |
| **December 1** | Test retry after timeout, concurrent settlement, amount tampering, and a different token. Finish the receipt page and export. |
| **December 2 by 18:00 CET** | Internal submission deadline, 11 hours before the official deadline. Record the demo, publish Git and the live URL, collect addresses and hashes, and verify access and the DoraHacks submission status in a clean session. |
| **December 4–5, if selected** | Check the schedule email. Deploy and verify the registry on `177` before presenting if needed. Show the `177` registry and label the HSP QA network and status. |

If Gateway access slips past November 28, continue with the registry and local reconciliation. Track 2 requires an actual HSP settlement, so label local runs accordingly. With a working DEX path, Track 1 remains an option before committing to development. Q25 and Q30 allow HSP QA alongside a registry on `177`. [Q&A](https://dorahacks.io/hackathon/hskchainseoul/q&a)

**Submission materials.** Provide the project and track description, Git repository with README, and demo video. Add instructions, a two-agent diagram, a live URL or replay, the actual HSK registry address and deployment transaction, the HSP `flow_id`, chain and transfer hash, and failed-case test results. Publish only sanitized evidence. Demo Day requires the `177` deployment. [Submission rules](https://dorahacks.io/hackathon/hskchainseoul/detail) · [Q&A, Q18 and Q31](https://dorahacks.io/hackathon/hskchainseoul/q&a)

**Readiness criteria.** A judge can use the submission links to review the amount breakdown, payment, HSK batch registration, and retry behavior without a wallet. The repository reproduces the core transitions. Each QA and mainnet result names its actual network.

## 7. DoraHacks build examples

These three pages were reviewed directly. Deployment claims, amounts, and test results come from the teams’ own descriptions. They illustrate how to present evidence to a judge. Use the official rules for submission requirements.

| Build | How the team presents it | What to reuse |
| --- | --- | --- |
| **HSK Sentinel Trader** | Opens with the track, followed by workflow, features, stack, Git, and video. Compares momentum and market making in one 90-day backtest. The buy/sell cycle uses local Hardhat with mock tokens and a mock router. | Keep the description short and label the environment of each run. [Build](https://dorahacks.io/build/52137) · [Git](https://github.com/naplex666/hsk-sentinel-trader) · [Video](https://youtu.be/9tEvqGS3hFo) |
| **BotHire HSK Settlement** | Starts with three concrete failure modes, then explains both agents, the HSP flow, limitations, tests, and transactions by phase. The build lists a `177` contract, and the published end-to-end run pairs HSK testnet `133` with HSP QA on Base Sepolia `84532`. The author identifies which work was new to the hackathon. | Use action, network, result, and link columns. Show the order price, HSP amount, contract address, and transfer hash separately. Describe additions to any existing code. [Build](https://dorahacks.io/build/52117) · [HSP transaction](https://sepolia.basescan.org/tx/0xd6a44619d83d414c1ba61090178e5e01d222d2706a5fcf68db61cab0da3e1e0e) |
| **Landed** | Introduces flight-delay compensation and puts the video, app, demo, evidence, Git branch, and contract address near the top. Covers an EIP-712 claim, duplicate protection, two HSP confirmations, and the role of AI. Its public demo can replay a recorded QA payment when the allowlisted server is offline. Simulated flight delays and earlier stand-in payments are labeled. | Make results accessible without signing in. Use a recorded QA run with verifiable links. Describe the model’s role, the checks performed by rules, and the network running the registry. [Build](https://dorahacks.io/build/52115) · [Proof](https://landed-delay.vercel.app/proof.html) · [Demo](https://landed-delay.vercel.app/demo.html) |

### Original UsageClearing build outline

- **Title:** UsageClearing for HSP.
- **One-line description:** *Two agents reconcile signed API usage records, settle the approved batch once through HSP, and publish a verifiable receipt on HSK Chain.*
- **Top fields:** Track 2, repository and branch, setup instructions, demo video, and a live demo or recorded replay.
- **Opening:** Explain who buys data, why reconciliation happens before settlement, and what judges will see. Use observed numbers once the run is complete.
- **How it works:** Two independent agents, signed receipts, duplicate filtering, an agreed amount, two approvals, HSP QA, and the HSK registry.
- **Evidence:** Accepted entries and reasons for exclusions, `flow_id`, original HSP status, transfer on the named QA chain, a separate `UsageBatchRegistry` event, and a retry test. Give the actual `133` or `177` registry address and the test command.
- **Status and scope:** State what was built during the hackathon, which data is simulated, what was checked by RPC, what runs on testnet, and where the registrar and operator are trusted.

## 8. Sources and research limits

- **DoraHacks.** [Hackathon](https://dorahacks.io/hackathon/hskchainseoul/) · [Submission and rules](https://dorahacks.io/hackathon/hskchainseoul/detail) · [Builds](https://dorahacks.io/hackathon/hskchainseoul/build) · [Hackers](https://dorahacks.io/hackathon/hskchainseoul/hackers) · [Teams](https://dorahacks.io/hackathon/hskchainseoul/team) · [Tracks](https://dorahacks.io/hackathon/hskchainseoul/tracks) · [Ask Question](https://dorahacks.io/hackathon/hskchainseoul/qa) · [Q&A](https://dorahacks.io/hackathon/hskchainseoul/q&a) · [Agentic Payment Guide](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide) · [Faucet & Tokens](https://dorahacks.io/hackathon/hskchainseoul/testnet-faucet-&-tokens) · [Organization](https://dorahacks.io/org/2904).
- **HSK Chain.** The legacy [hsk.xyz](https://hsk.xyz) domain redirects to [hskchain.net](https://hskchain.net/). [Documentation](https://docs.hskchain.net/) · [HashFans](https://hashfans.io/) · [HashFans Docs](https://hashfans.io/docs) · [@HSKChain](https://x.com/HSKChain) · [GitHub Eco Lab](https://github.com/HashkeyHSK) · [Application Developments](https://github.com/orgs/HashkeyHSK/discussions/categories/application-developments).
- **Direct retrieval.** Scrapling `0.5.1` received HTTP `200` from all nine requested Seoul pages, plus `/detail`, `/org/2904`, and three build pages. This provided the rules, Q&A, HSP guide, and Faucet Guide. Earlier requests through the web tool and Lightpanda returned `405`. Firecrawl Cloud required an API key. [Scrapling Fetcher](https://scrapling.readthedocs.io/en/latest/fetching/static.html)
- **Tab contents at the time.** DoraHacks displayed `48` Builds and `183` Hackers. The Builds page described organizer review, and the fetched HTML contained neither project entries nor participant profiles. Team describes how to use **Need Teammates** during registration or submission. Ask Question accepts organizer questions and Q&A displays published answers. The organization profile highlights PayFi and real-world assets. [Builds](https://dorahacks.io/hackathon/hskchainseoul/build) · [Hackers](https://dorahacks.io/hackathon/hskchainseoul/hackers) · [Team](https://dorahacks.io/hackathon/hskchainseoul/team) · [Ask Question](https://dorahacks.io/hackathon/hskchainseoul/qa) · [Q&A](https://dorahacks.io/hackathon/hskchainseoul/q&a) · [Organization](https://dorahacks.io/org/2904)
- **Verification scope.** The research used public build claims and transaction links. It did not reproduce those projects’ code or on-chain flows. Network restrictions prevented a local `eth_chainId` check, so the listed network parameters come from official documentation. This research phase preceded the ProofThenPay deployment and HSP QA run.
