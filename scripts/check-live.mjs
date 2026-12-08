import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { capabilities, quote, recoverChannel } from "../src/x402.mjs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const get = async (url) => {
  assert.ok(
    [
      "https://api.solidrpc.io",
      "https://rpc.solidrpc.io",
      "https://solidrpc.io",
    ].includes(new URL(url).origin),
  );
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, 200);
  return response;
};
const onboarding = (
  await (await get("https://api.solidrpc.io/agent/v1/onboarding")).json()
).payPerRequest;
const c = await capabilities();
for (const key of [
  "buyerGuide",
  "capabilities",
  "openapi",
  "pricingManifest",
  "rpc",
])
  assert.equal(c.links[key], onboarding[key]);
const guide = await (await get(c.links.buyerGuide)).text();
for (const word of [
  "read-session",
  "requestHash",
  "channel_funding_required",
  "solidrpc-parallel",
])
  assert.ok(guide.includes(word));
assert.ok((await (await get(c.links.pricingManifest)).json()).resources.length);
for (const url of [c.links.openapi, c.links.discoveryOpenapi]) {
  const doc = await (await get(url)).json();
  assert.ok(doc.paths["/x402/batch/read-session"].post);
  assert.ok(doc.components.schemas.Quote.properties.requestHash);
}
assert.equal(c.parallelPayments.extension, "solidrpc-parallel");
assert.equal(c.limits.parallelCallsPerWallet, 1000);
assert.equal(c.limits.parallelCallsPerChannel, 1000);
assert.equal(c.resultRetentionSeconds, 300);
assert.equal(c.withdrawDelaySeconds, 259200);
const body = { jsonrpc: "2.0", method: "eth_blockNumber", params: [], id: 1 };
const offer = await quote(8453, body, c);
const batch = await quote(8453, [body, { ...body, id: 2 }], c);
assert.equal(
  BigInt(batch.quote.amountUnits),
  2n * BigInt(offer.quote.amountUnits),
);
const account = privateKeyToAccount(generatePrivateKey());
const a = c.selfPricing.acceptedTemplate;
const config = {
  payer: account.address,
  payerAuthorizer: account.address,
  receiver: a.payTo,
  receiverAuthorizer: a.extra.receiverAuthorizer,
  token: a.asset,
  withdrawDelay: a.extra.withdrawDelay,
  salt: "0x" + randomBytes(32).toString("hex"),
};
const state = await recoverChannel(account, config);
assert.equal(state.charged, "0");
assert.equal(state.busy, false);
const client = new Client({ name: "compatibility", version: "1" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../src/cli.mjs", import.meta.url)), "mcp", "--wallet-only"],
    env: {
      PATH: process.env.PATH,
      SOLIDRPC_CONFIG_DIR: "/nonexistent-solidrpc-profile",
      SOLIDRPC_READ_ONLY: "1",
    },
  }),
);
try {
  const result = await client.callTool({
    name: "solidrpc_x402_quote",
    arguments: { chainId: 8453, body },
  });
  assert.equal(
    JSON.parse(result.content[0].text).requestHash,
    offer.quote.requestHash,
  );
} finally {
  await client.close();
}
console.log(
  "Live discovery, schemas, single and batch quotes, MCP quote and signed empty channel lookup passed. No payment submitted.",
);
