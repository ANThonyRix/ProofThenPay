# ProofThenPay

ProofThenPay lets a buyer agent verify work before paying a provider agent. The provider collects a report on three ERC-20 transfer events. A designated verifier checks the report independently against source receipts over RPC. `JobRegistry` stores the terms and decision. `JobEscrow` pays the provider after acceptance or returns the test tokens to the buyer after expiry.

## Public demo

The public site shows receipts for the HSP QA funding transfer, the HSK testnet decision, and the Sepolia settlement. The interactive replay shows two recorded local runs. Watch the demo video or try the workflow with a browser wallet. [ProofThenPay](https://proofthenpay.vercel.app) · [Demo video](https://proofthenpay.vercel.app/#demo-video) · [Testnet workspace](https://proofthenpay.vercel.app/testnet)

In `/testnet`, the buyer prepares a job, deploys escrow on Ethereum Sepolia, registers the job on HSK testnet, and sends test USDC from their wallet. Share the job link with the provider and verifier, and give the verifier the funding transaction hash. Once Sepolia finalizes the transfer, the verifier records funding. The provider submits a report and downloads the JSON file for the verifier. The verifier uploads it, checks the original transfers, authorizes payout, and records the settlement on HSK testnet. The buyer can claim a refund after the specified deadline if escrow remains open.

A job requires three distinct addresses. The buyer needs test USDC, and each signer needs test gas on the network used for their transaction. The public workspace uses direct wallet transfers of test USDC. The home page shows the evidence from the separate HSP QA run.

The static site lives in `proofthenpay-site/`. `npm run site:evidence` exports the approved fields from the local run. Before deploying the site, rebuild the browser client with `npm run site:testnet`, then run `vercel deploy --prod --cwd proofthenpay-site` from the repository root.

## Run locally

Install Node.js 24+ and Foundry, then run:

```powershell
npm ci
npm start
```

Open `http://127.0.0.1:4173`. The console starts in simulation mode with local sample data and labels this mode in the interface.

### Run the contracts end to end

Start a local chain in one terminal:

```powershell
anvil --host 127.0.0.1
```

Run the following from the repository root in another terminal:

```powershell
forge build
npm run demo:chain
npm start
```

By default, the script uses a single Anvil chain with ID `31337`. It deploys a registry, a test ERC-20 token, and two escrow contracts. In the first job, all three receipts match and the provider receives the payout. In the second, a reported amount is changed and the script advances the local clock so the buyer can claim a refund. The console reads `.data/chain-evidence.json` and displays the local transaction hashes. These runs use a test token and do not call HSP.

To rehearse the two-network workflow, keep the first Anvil instance for the registry and start a second one for escrow:

```powershell
anvil --host 127.0.0.1 --port 8546 --chain-id 31338
```

Point the demo at the second RPC endpoint:

```powershell
$env:ANVIL_PAYMENT_RPC_URL = 'http://127.0.0.1:8546'
npm run demo:chain
```

The script records verification on `31337` and executes payouts and refunds on `31338`. It compares the terms hash across both chains, binds the verifier’s signature to the settlement escrow, and checks the final state over both RPC endpoints. The exported evidence identifies the chain for each transaction. A local test transfer funds the escrow. Run the HSP QA integration separately.

### HSK testnet registry

`JobRegistry` is deployed on chain `133`. Its runtime bytecode was checked against the local build. [Contract](https://testnet-explorer.hskchain.net/address/0x93544cb84a3877b97cd00a7926b9ffa9601e1e7e) · [Deployment transaction](https://testnet-explorer.hskchain.net/tx/0x4c5246fd89f615da7ab250a13ab2a21044d38e810a3cdd85bfdadea8cd097be2)

`npm run registry:testnet` checks a known deployment receipt or estimates gas for a first deployment. Pass `--broadcast` to deploy. Once the transaction hash is saved, subsequent runs check that same transaction. The script requires chain ID `133` and a test wallet key from the local `.env`.

### Collect a report and verify it independently

In `input.json`, set an `input` object with `chainId` and `items`. Provide exactly three distinct `txHash` and `logIndex` pairs from the selected network. The `collect` command builds a report and its hash. The `verify` command checks that report or an exported Anvil report using its own RPC client. Point the verifier at the same chain and blocks.

```powershell
npm run report -- collect input.json http://127.0.0.1:8545
npm run report -- verify proofthenpay-accepted.json http://127.0.0.1:8545
```

`verify` exits with code `1` when it rejects a report. It reports an unavailable source RPC as a separate error. To use HSK testnet, choose its RPC, set `chainId` to `133`, and supply three real events from that chain.

## HSP QA

The payment CLI uses the official MCP Gateway. It supports EIP-3009 on QA networks `133`, `84532`, and `11155111`. Test contract recipients with a small QA run after HSP Operations approves the egress IP. The contract demo and local console work without gateway access.

`npm run hsp -- doctor` runs locally. It checks the allowlist flag, the checkout draft, and the format of the local signing configuration. If you pass the path to `checkout.local.json`, it also checks that the configured payer matches the signing key. The command reports the check results without printing the key. If your workspace already contains `.data/hsp/allowlist-request.txt`, verify the public egress IP before using the draft with the [official support chat](https://t.me/+o8jNDBE_cf44NWFl). Provide the updated IP if the client's egress route changes.

After HSP Operations approves the egress IP, set `HSP_QA_ALLOWLISTED=1` and query the current tool schemas and network configuration:

```powershell
npm run hsp -- tools
npm run hsp -- config
```

Use `QaRecipientProbe` for the first contract-recipient check. It accepts a standard ERC-20 transfer. Anyone can trigger a refund, and the contract sends the tokens only to the `REFUND_TO` address set at deployment. You can deploy the probe on the supported QA networks or local Anvil. Use the gateway’s configured token and fund the deployer with test gas. The following command assumes `$qaRpc`, `$qaToken`, and `$qaPayer` are already set:

```powershell
forge create contracts/src/QaRecipientProbe.sol:QaRecipientProbe --rpc-url $qaRpc --account hsp-deployer --broadcast --constructor-args $qaToken $qaPayer
```

Set `payTo` to the deployed probe address. Once the payment finalizes, save the `flowId`, `paymentRequestId`, verified `Transfer` from `status`, and the probe address. Run `cast send $qaProbe 'refund()' --rpc-url $qaRpc --account hsp-deployer` on the same testnet. Confirm that the ERC-20 tokens reached `$qaPayer` and that the probe has a zero balance. This checks contract-recipient support. The end-to-end `JobEscrow` run is a separate test.

Create a local `checkout.local.json` with the following fields:

| Field | Value |
| --- | --- |
| `jobId` | A unique attempt identifier using ASCII letters, digits, underscores, and hyphens. |
| `merchant`, `payer`, `payTo` | The exact team name in HSP, a dedicated test wallet address, and the receiving escrow address. |
| `chainId`, `token`, `rpc` | The testnet ID, the EIP-3009 token from `get_chain_config`, and the HTTPS RPC for that network. |
| `minimumCreditRaw`, `maxAuthorizationRaw` | The agreed minimum credit and maximum authorization including fees, as decimal strings in the token’s smallest unit. |
| `cart` | A Cart Mandate matching the current `create_order` schema and gateway guide. Use the configured token and chain, and price the service in USD. |

Set up a dedicated QA wallet before running `pay`. `npm run hsp` reads the ignored local `.env` and accepts `HSP_QA_PRIVATE_KEY` or the existing `wallet` entry. The CLI asks for separate confirmations before signing and submitting.

```powershell
npm run hsp -- create checkout.local.json
npm run hsp -- pay checkout.local.json
npm run hsp -- status checkout.local.json
```

Order IDs and attempt markers are stored in `.data/hsp/`. After a network error during or after submission, query `status` for the same job. `payment-safe` reports the gateway’s intermediate status. On `payment-finalized`, the CLI checks team attribution, chain ID, and the exact ERC-20 `Transfer` over RPC. The payment CLI and local contract demo run separately. [HSP QA guide](https://dorahacks.io/hackathon/hskchainseoul/agentic-payment-guide)

### Test JobEscrow across both testnets

`npm run escrow:qa -- prepare` prepares a job named `ptp-jobescrow-qa-01`. It creates three test transfers on HSK testnet, deploys `JobEscrow` on Ethereum Sepolia, registers the job, and compares the terms hash on both networks. It uses test gas. Local state and test-role keys are stored in `.data/hsp/ptp-jobescrow-qa-01/`. A repeat run checks the original transactions using the saved hashes.

Use `ptp-jobescrow-qa-01` as the HSP `jobId`, the `escrow` address from `prepared.json`, and a price of USD 1. After payment, `npm run escrow:qa -- settle` polls HSP for up to 30 minutes. It accepts `payment-safe` and `payment-finalized` as evidence of attribution when `attribution_verified=true`. If the gateway subsequently returns `30001`, the command uses the saved attribution for that exact order. An explicit HSP rejection stops settlement.

Two Sepolia RPC endpoints must confirm the same canonical finalized block and the exact authorized USDC transfer before the deadline. The command records the gateway status and chain verification in `funding-verification.json`, records acceptance on HSK testnet, pays the provider, and saves `settled.json`. `npm run escrow:qa -- verify-funding` runs the same funding check without signing or submitting a transaction.

## Tests and project status

```powershell
npm test
npm run typecheck
npm run test:contracts
```

The local demo covers both payouts and refunds. The registry is live on HSK testnet. On public testnets, the official HSP QA Gateway funded `JobEscrow` and the verifier approved the report before payout. The first payout used a manual Sepolia finality check. The automated fallback was subsequently tested against the same payment after the HSP status error. A separate LLM integration still needs end-to-end validation. See [the project plan and receipts](ProofThenPay.md) for the submission details and complete testnet evidence.

## Contributing

Use English for documentation, interface text, code comments, and commit messages.
