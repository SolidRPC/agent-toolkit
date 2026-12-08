# RPC examples

## Free wallet-only quote

From a fresh checkout, run this with Node.js 22.20.0 or later. It needs no wallet, credentials or package installation.

```sh
node examples/base-block-quote.mjs
```

The script reads `payPerRequest.rpc` from [live onboarding](https://api.solidrpc.io/agent/v1/onboarding) and sends one unsigned `eth_getBlockByNumber("latest", false)` request for Base. It stops at HTTP 402. Read the scheme, payment network and amount from `accepts[0]`, and the expiry from `quote.expiresAt`. Save the returned request hash with the payment ID. Before printing the USDC price, the script checks the asset and payment network against live capabilities and verifies the quote has time remaining.

To buy the result, follow onboarding’s `payPerRequest.capabilities`, `payPerRequest.openapi` and [buyer guide](https://rpc.solidrpc.io/x402/batch/guide.md) for x402 batch settlement, including funding, signing and recovery. Get approval for the fee, any reusable USDC deposit and ETH gas before moving funds.

## Use an existing funded channel

Run the scripts from a checkout after `npm ci --ignore-scripts`. If you installed the npm package, use its `node_modules/@solidrpc/agent/examples` directory. For your first deposit follow the [buyer guide](https://rpc.solidrpc.io/x402/batch/guide.md). These examples never deposit, withdraw or broadcast blockchain transactions.

Set three environment variables on your own machine.

| Variable | Value |
| --- | --- |
| `SOLIDRPC_SIGNER_MODULE` | Absolute path to a trusted local JavaScript module that default-exports your wallet account with `address`, `signMessage` and `signTypedData`, such as a viem local account. This module runs code. Use one you control. |
| `SOLIDRPC_CHANNEL_FILE` | Private JSON file with `channelId` and `config`. Use the original payer, payerAuthorizer, receiver, receiverAuthorizer, token, numeric withdrawDelay and salt inside `config`. |
| `SOLIDRPC_APPROVED_PAYMENTS_DIR` | Absolute path to a dedicated private directory for signed requests. On Unix use mode 700 for the directory and 600 for the channel file. Only share the directory with MCP if the agent may submit every payment there. |

Read the [prices](https://solidrpc.io/.well-known/x402), [capabilities](https://rpc.solidrpc.io/x402/batch/capabilities) and [terms](https://rpc.solidrpc.io/x402/batch/terms). Confirm the channel ID matches the original deposit. Recover the accepted amount for free.

```sh
node examples/recover-channel.mjs
```

Set `PRICE` to the approved cost of one Base `eth_blockNumber` call in integer units, `CEILING` to the approved **lifetime total** for this channel, and `TERMS` to the accepted revision. Each unit is 0.000001 USDC. If the channel already spent 17 units and you approve two more calls at 3 units each, the ceiling is 23. Include pending payments and never sign above your approved limit. A signed ceiling can remain collectible. Keep every voucher private.

Choose **one** command. Each run creates new purchases. The parallel example pays for two calls.

```sh
node examples/pay.mjs quoted "$PRICE" "$CEILING" "$TERMS" --pay
node examples/pay.mjs self "$PRICE" "$CEILING" "$TERMS" --pay
node examples/pay.mjs parallel "$PRICE" "$CEILING" "$TERMS" --pay
```

### Use the SDK in your app

Supply your wallet account, saved channel, absolute private directory and approved values as above. Keep the same payment ID for every retry. Save the ID in your own job record before signing. The SDK saves a private file named after that ID and refuses to replace it. Send the first request within 150 seconds of signing and before the quote expires, whichever comes first. Signing never extends a quote. If a reply is lost, retry the same signed payment even after that window. Pass a current `offer` from `quote()` to use quoted pricing. Omit it to pay the known price directly.

```js
import { randomUUID } from 'node:crypto'
import { capabilities, preparePayment, sendSaved, recoverChannel } from '@solidrpc/agent/x402'

const live = await capabilities()
const paymentId = randomUUID()
const saved = await preparePayment({
  account, config, channelId, directory, paymentId, capabilities: live,
  chainId: 8453, body: { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] },
  amount: approvedPrice, ceiling: approvedLifetimeTotal, termsRevision: approvedTerms
})
const reply = await sendSaved(directory, paymentId)
const state = await recoverChannel(account, config, paymentId, saved.requestHash)
```

Reuse `live` across a group of calls. Refresh it when pricing or terms change. Use a fresh ID for each distinct purchase. Check `reply.status`, `reply.data` and `reply.retryAfter`. The SDK returns HTTP errors to the caller and never raises the ceiling or retries automatically. A transport error can leave the outcome unknown. Transaction submission requires separate approval and an explicit `allowTransaction: true`.

### Recover a payment

```sh
node examples/recover-channel.mjs "$PAYMENT_ID" "$REQUEST_HASH"
solidrpc x402 send "$PAYMENT_ID"
solidrpc x402 receipt "$PAYMENT_ID" "$RECEIPT_ID"
```

Use the first command for a free lookup. The second submits the saved request and can spend its approved price if it has not run. The third fetches a saved result. For HTTP 202 wait for the indicated delay. Retrieve the result within five minutes of completion. Expiry leaves the charge intact. Keep the original file. Never start a replacement purchase while the outcome is uncertain.

For HTTP 410, check the error code.

| Code | What to do |
| --- | --- |
| `response_expired` | The call was charged. The saved result is gone. Do not buy it again automatically. |
| `quote_expired` | The quote expired. Get a fresh quote and check its price before signing again. |
| `parallel_authorization_expired` | The signed request is outside its time window. Check your clock before signing again. |

For either expired quote or authorization, check the original payment ID with a free channel lookup first. If it is pending or the outcome is unclear, stop and keep the original ID. Only sign a replacement with a new ID after confirming the old call was not charged and the new price is approved.

If a local file error says nothing was sent, that applies only to this attempt. Restore the original file and check its permissions. If an earlier attempt may have reached SolidRPC, look up the original ID.

Lookup signs with the channel payer and needs a channel where one wallet key is both payer and payer authorizer.

If a price is wrong, review the corrected quote before signing again. For `channel_funding_required` check pending calls, available funds and the approved ceiling. Wait for a free slot on a concurrency limit. Stop on `wallet_refused`. A completed batch costs its full price even if individual calls fail.

## Account RPC reads

These examples make billable reads with an account RPC key. Use only within the owner's approved usage budget. Keep the `ak_` key in a secret manager or private environment file outside the repository.

Set `RPC_ORIGIN=https://rpc.solidrpc.io` and `RPC_KEY_FILE` to your private RPC key file. Read each script's additional required variables before running:

```sh
node examples/base-balances.mjs
node examples/ethereum-usdc-transfers.mjs
node examples/multichain-check.mjs
```

See the matching guides for inputs and limitations:

- https://solidrpc.io/agents/examples/base-balances
- https://solidrpc.io/agents/examples/ethereum-usdc-transfers
- https://solidrpc.io/agents/examples/multichain

`rpc-client.mjs` is the shared account RPC request helper. Do not use `sa_` management tokens in these scripts.
