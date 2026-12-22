# SolidRPC agent toolkit

Let an agent connect your application to blockchain RPC within your approved budget. SolidRPC handles routing, failover, monitoring, and recovery behind one RPC integration.

This repository contains a Node.js SDK and CLI, a local MCP server, an agent skill, and runnable RPC examples. The hosted MCP endpoint is also available at `https://api.solidrpc.io/agent/mcp`.

## Pay for an RPC call with a wallet

You can pay in USDC on Base without a SolidRPC account or RPC key. Start with the [buyer guide](https://rpc.solidrpc.io/x402/batch/guide.md) and [live limits](https://rpc.solidrpc.io/x402/batch/capabilities). A wallet and HTTP are enough.

| What you need | Where to start |
| --- | --- |
| Check prices for free | [Method prices](https://solidrpc.io/.well-known/x402) or `solidrpc x402 quote` |
| Build an app | Import `@solidrpc/agent/x402` for wallet payments or `SolidRPC` from `@solidrpc/agent` for account management |
| Use an agent | Install the [skill](skills/solidrpc/SKILL.md) or start the local MCP server |
| Try a funded call | [Examples for quotes, direct pricing, parallel calls and recovery](examples/README.md) |

A free quote for the latest Base block takes one command after installing the CLI.

```sh
echo '{"jsonrpc":"2.0","id":1,"method":"eth_getBlockByNumber","params":["latest",false]}' | solidrpc x402 quote 8453
```

For JavaScript, install `npm install @solidrpc/agent` in your project.

```js
import { quote } from '@solidrpc/agent/x402'

const offer = await quote(8453, { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] })
console.log(offer.quote.amountUnits, offer.quote.requestHash)
```

If you know the price, skip the quote and send the paid request directly. A wrong price returns a corrected quote without a charge. Reuse your funded channel. The first call can take about 150 ms longer. A channel check lasts up to 15 minutes.

A regular voucher handles one request at a time. The SDK uses the parallel payment extension, even for one call. Check live limits before sending up to 1,000 calls at once per channel and per wallet. Your approved spending limit and available balance still apply. A JSON-RPC batch can contain up to 50 calls.

Save your channel settings, salt, channel ID and each signed payment privately. Send the first request within 150 seconds of signing and before the quote expires, whichever comes first. Signing never extends a quote. After a lost reply, retry the same payment ID and signed request, even after that window. Recover the accepted total with `recoverChannel`. Lookup needs one wallet key as both payer and payer authorizer. Fetch paid results within five minutes of completion.

For HTTP 410, check the error code.

| Code | What to do |
| --- | --- |
| `response_expired` | The call was charged. The saved result is gone. Do not buy it again automatically. |
| `quote_expired` | The quote expired. Get a fresh quote and check its price before signing again. |
| `parallel_authorization_expired` | The signed request is outside its time window. Check your clock before signing again. |

For either expired quote or authorization, check the original payment ID with a free channel lookup first. If it is pending or the outcome is unclear, stop and keep the original ID. Only sign a replacement with a new ID after confirming the old call was not charged and the new price is approved.

If a local file error says nothing was sent, that applies only to this attempt. Restore the original file and check its permissions. If an earlier attempt may have reached SolidRPC, look up the original ID.

### Wallet tools in local MCP

Run `solidrpc mcp --wallet-only` to skip loading account credentials. In the desktop bundle, leave the token file empty for wallet tools only.

- `solidrpc_x402_info` returns live limits and links. Pass a chain ID for supported methods.
- `solidrpc_x402_quote` returns a free price and request hash. Both tools work without a management token.
- `solidrpc_x402_submit` is optional. Set `SOLIDRPC_APPROVED_PAYMENTS_DIR` on a trusted local server to let it submit **any signed request in that directory** by payment ID. Include a receipt ID to retrieve a result. Send the first request within 150 seconds of signing and before the quote expires, whichever comes first. Signing never extends a quote. Only put payments there that the agent may execute and read. Read-only mode hides this tool.

Keep signing in your wallet. Never paste keys or signed payments into chat. The hosted management MCP is separate. See [live onboarding](https://api.solidrpc.io/agent/v1/onboarding) for HTTP access.

## Account access

Read [agent onboarding](https://api.solidrpc.io/agent/v1/onboarding) and the [setup guide](https://solidrpc.io/docs/agents). The live onboarding response supplies availability, payment network, terms, pricing, limits, and recovery steps. Read those values at setup time.

For an existing account, delegate an agent credential from a paid plan or PAYG account. Free accounts cannot delegate agent control. For a new account, obtain the owner's email, account-creation and terms approval, and separate payment and usage ceilings. Account provisioning itself spends nothing. Email verification and a password are not required for agent activation. The owner can claim dashboard access later.

| Credential | Purpose | Destination |
| --- | --- | --- |
| `sa_` management token | Account, keys, usage and billing | `https://api.solidrpc.io/agent/v1` and `/agent/mcp` |
| `ak_` RPC key | Blockchain requests | RPC URL returned by `/networks` |

## Install the account CLI and MCP server

The minimum runtime is Node.js 22.20.0. Use the latest patch of a [supported Node.js LTS release](https://nodejs.org/en/about/previous-releases). Install the current npm release.

```sh
npm install --global @solidrpc/agent@latest
solidrpc --help
solidrpc request GET /onboarding
```

For reproducible installs, replace `latest` with a published version from [npm](https://www.npmjs.com/package/@solidrpc/agent?activeTab=versions).

The CLI and local MCP server are included in this one package. Run `solidrpc mcp` to start the MCP server. Release downloads contain the npm tarball, source ZIP, and desktop MCP bundle. The bundle includes its runtime dependencies and requires Node.js 22.20 or later.

For development, run the following from a checkout.

```sh
npm ci --ignore-scripts
npm test
node src/cli.mjs request GET /onboarding
```

Published downloads are available in [GitHub Releases](https://github.com/SolidRPC/agent-toolkit/releases). See [the release procedure](https://github.com/SolidRPC/agent-toolkit/blob/main/release/README.md) for review and verification.

## Give your agent account access

Save only the `sa_` token in an owner-only file outside your repository. Configure `SOLIDRPC_TOKEN_FILE` with its absolute path. A secret manager can supply `SOLIDRPC_TOKEN` instead. Choose one source.

```sh
export SOLIDRPC_TOKEN_FILE=/absolute/private/solidrpc-management.key
solidrpc request GET /me
solidrpc request GET /networks
solidrpc mcp
```

From a source checkout, replace `solidrpc` with `node src/cli.mjs`.

MCP setup templates for Codex, Claude Code/Desktop, and Cursor are in [configs](configs/README.md). They use the local process and a token file. The server reads that one file and sends the token to the SolidRPC management API by default. An explicit `SOLIDRPC_URL` override can send it to a loopback development server. Never use a real credential for loopback tests. Redirects are rejected.

Set `SOLIDRPC_READ_ONLY=1` for a locally enforced read-only session. This hides wallet submission and blocks account mutations, credential operations and RPC-key secret reads before a network call. Server-side credential scopes remain the authority for account permissions.

### Connect to the hosted MCP server

Use Streamable HTTP at `https://api.solidrpc.io/agent/mcp`. The client must send `Authorization: Bearer <management-token>` with a scoped SolidRPC `sa_` management token. Store the token in the client's private credential settings or supply it through an environment variable. The hosted server uses bearer-token authentication. Use local stdio if your client only supports OAuth.

If a directory's quickstart adds only the URL, configure the required header before connecting. HTTP 401 with a Bearer challenge means the server needs a valid management token. See the [remote configuration](configs/README.md#hosted-streamable-http) for a Codex example.

## Account provisioning and recovery

Read the terms URLs and current revision in onboarding. After owner approval, send JSON on stdin:

```sh
solidrpc provision < /absolute/private/approved-account.json
```

The input contains `email`, `termsRevision`, and `acceptTerms: true`. The CLI saves the bootstrap secret before the network request. Repeat the same input and profile after a lost response. Use `SOLIDRPC_PROFILE` for separate accounts.

Follow the live onboarding steps to sign the approved budget and fund the account. The [prepaid account funding example](https://api.solidrpc.io/agent/v1/example) explains the external wallet flow. This toolkit does not hold wallet keys or automatically pay. Persist idempotency keys and payment proofs privately before submission. For uncertain payments, inspect the existing funding intent and follow its recovery instructions. Never create a second payment to guess whether the first succeeded.

After funding settles, rotate the bootstrap credential to obtain operational scopes. `solidrpc rotate` saves a replacement and a private retirement journal before retiring the old credential. Its output includes scopes and bootstrap status. If retirement fails, it returns `replacementSaved:true` and `oldRevoked:false` with exit code 2. Run `solidrpc retire-previous` to retry retirement without creating another credential. For external token files or secret managers, use explicit management requests and persist the replacement before revoking the old token. If rotation's response is lost, the old token remains usable. Repeated rotation can create orphaned credentials, so inspect and retire those deliberately.

`solidrpc request` emits the API response. Key creation and credential rotation can return secrets. On POSIX shells, use an owner-only directory and create a fresh output file with private permissions. For example, with approved key creation input:

```sh
(umask 077; set -C; solidrpc request POST /keys \
  < /absolute/private/approved-key-request.json \
  > /absolute/private/created-key.json)
```

Use a new output filename for each attempt and reuse the same idempotency key when retrying the same request. On Windows, use an owner-only directory and file ACLs. `sa_` credentials alone cannot approve a wallet budget. Card subscription purchases remain an owner action.

## Account MCP tools

The MCP server exposes account network discovery, RPC key listing/creation/revocation, usage, billing, top-up quotes, support tickets, and a generic management request tool. `solidrpc_top_up` reserves a quote for prepaid account credit. Funding requires a separate wallet action. Support-ticket creation sends a message, so use it only when the owner requests contact. Clients must retain their own approval controls for writes and payments.

## Account RPC examples

Use a separate `ak_` key in a private file selected by `RPC_KEY_FILE`, and set `RPC_ORIGIN=https://rpc.solidrpc.io`. These scripts make billable read calls and require an approved usage budget. Read [examples/README.md](examples/README.md) before running them.

- Base ETH and USDC balances
- Ethereum USDC Transfer export
- Ethereum, Base and Arbitrum connectivity

## Agent skill

The skill is in [skills/solidrpc/SKILL.md](skills/solidrpc/SKILL.md). From a separate project, install this local checkout with the skills CLI:

```sh
npx skills add /absolute/path/to/agent-toolkit --skill solidrpc -a codex claude-code cursor
```

For Cursor, if the shared skill is not listed, copy the same `SKILL.md` into `.cursor/skills/solidrpc/SKILL.md` in your project and start a fresh session. Codex uses `.agents/skills/solidrpc/SKILL.md`, and Claude Code uses `.claude/skills/solidrpc/SKILL.md`.

Install the skill directly from this public repository:

```sh
npx skills add SolidRPC/agent-toolkit --skill solidrpc -a codex claude-code cursor
```

Each npm package and release download contains the skill from its release. Refresh the installed skill for the latest payment and recovery instructions.

## Development

Run `npm test` and `npm run check:public`. Never add credentials, local profiles, wallet keys, private infrastructure configuration, or unpublished operational records to this repository. The public package is an extraction of the existing SolidRPC client, with local safety and packaging adaptations.

Credential operations are deliberately unavailable through the generic MCP tool. Use the CLI or an explicit API workflow that saves replacement credentials before retiring old ones. Read-only mode also blocks secret retrieval. Creating an RPC key in normal MCP mode still returns the new key through the tool result, so that client's transcript can contain it. Use a CLI request redirected to a private file when the key must stay out of model transcripts.

Configuration storage must be a dedicated private directory. The CLI rejects shared directories instead of changing their permissions. On POSIX systems it also rejects token files accessible to other users or owned by someone else. On Windows, configure owner-only ACLs yourself. Help and version commands do not load credentials.
