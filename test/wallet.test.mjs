import test from "node:test";
import assert from "node:assert/strict";
import {
  chmod,
  writeFile,
  mkdtemp,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { verifyTypedData, verifyMessage } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { computeChannelId } from "@x402/evm/batch-settlement";
import {
  preparePayment,
  sendSaved,
  requestHash,
  recoverChannel,
  quote,
  capabilities as liveCapabilities,
  AUTHORIZATION_LIFETIME_MS,
} from "../src/x402.mjs";
import { managementServer, walletServer } from "../src/mcp.mjs";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";

const account = privateKeyToAccount(generatePrivateKey());
const config = {
  payer: account.address,
  payerAuthorizer: account.address,
  receiver: "0x" + "11".repeat(20),
  receiverAuthorizer: "0x" + "22".repeat(20),
  token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  withdrawDelay: 259200,
  salt: "0x" + "aa".repeat(32),
};
const channelId = computeChannelId(config, 8453);
const extra = {
  receiverAuthorizer: config.receiverAuthorizer,
  withdrawDelay: 259200,
  solidrpcPricing: "self",
  solidrpcPriceVersion: "v",
  solidrpcTermsRevision: "terms",
};
const template = {
  scheme: "batch-settlement",
  network: "eip155:8453",
  asset: config.token,
  payTo: config.receiver,
  extra,
};
const capabilities = {
  enabled: true,
  scheme: template.scheme,
  paymentNetwork: template.network,
  priceUnit: "0.000001 USDC",
  priceVersion: "v",
  termsRevision: "terms",
  withdrawDelaySeconds: 259200,
  recipient: config.receiver,
  asset: config.token,
  selfPricing: { acceptedTemplate: template },
  parallelPayments: { extension: "solidrpc-parallel" },
  limits: { batchItems: 50 },
  networks: [
    { chainId: 1, methods: ["eth_chainId", "eth_sendRawTransaction"] },
  ],
};
const body = { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] };
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "wallet-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return {
    directory,
    account,
    config,
    channelId,
    chainId: 1,
    body,
    amount: "3",
    ceiling: "6",
    termsRevision: "terms",
    paymentId: randomUUID(),
    capabilities,
  };
}
test("parallel purchases bind the chain, body, payment ID, terms and shared ceiling", async (t) => {
  const p = await fixture(t);
  const ids = [p.paymentId, randomUUID()];
  await Promise.all(
    ids.map((paymentId, id) =>
      preparePayment({ ...p, paymentId, body: { ...body, id } }),
    ),
  );
  for (const [id, paymentId] of ids.entries()) {
    const file = join(p.directory, paymentId + ".json");
    if (process.platform !== "win32")
      assert.equal((await stat(file)).mode & 0o077, 0);
    const { payment } = JSON.parse(await readFile(file));
    assert.equal(payment.accepted.extra.solidrpcQuote, undefined);
    assert.equal(payment.extensions["payment-identifier"].info.id, paymentId);
    const domain = {
      name: "x402 Batch Settlement",
      version: "1",
      chainId: 8453,
      verifyingContract: "0x4020074e9dF2ce1deE5A9C1b5c3f541D02a10003",
    };
    const voucher = payment.payload.voucher;
    const verify = (primaryType, fields, message, signature) =>
      verifyTypedData({
        address: account.address,
        domain,
        primaryType,
        types: {
          [primaryType]: fields.map(([name, type]) => ({ name, type })),
        },
        message,
        signature,
      });
    const shared = { channelId, maxClaimableAmount: "6" };
    assert.ok(
      await verify(
        "Voucher",
        [
          ["channelId", "bytes32"],
          ["maxClaimableAmount", "uint128"],
        ],
        shared,
        voucher.signature,
      ),
    );
    const auth = payment.extensions["solidrpc-parallel"].info;
    const remaining = auth.expiresAt - Date.now();
    assert.ok(remaining > AUTHORIZATION_LIFETIME_MS - 10000);
    assert.ok(remaining <= AUTHORIZATION_LIFETIME_MS);
    assert.ok(AUTHORIZATION_LIFETIME_MS < 180000);
    const hash = (v) =>
      "0x" +
      createHash("sha256")
        .update(
          JSON.stringify(
            v,
            [
              ...new Set(
                JSON.stringify(v)
                  .match(/"[^"]+":/g)
                  .map((k) => k.slice(1, -2)),
              ),
            ].sort(),
          ),
        )
        .digest("hex");
    const message = {
      ...shared,
      paymentId,
      requestHash: hash({ chainId: 1, body: { ...body, id } }),
      requirementsHash: hash(payment.accepted),
      expiresAt: auth.expiresAt,
    };
    assert.ok(
      await verify(
        "SolidRPCRequest",
        [
          ["channelId", "bytes32"],
          ["paymentId", "string"],
          ["requestHash", "bytes32"],
          ["requirementsHash", "bytes32"],
          ["maxClaimableAmount", "uint128"],
          ["expiresAt", "uint64"],
        ],
        message,
        auth.signature,
      ),
    );
  }
});
test("timeout preserves exact payment across retries, never overwrites it or follows redirects", async (t) => {
  const p = await fixture(t);
  await preparePayment(p);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, init });
    if (calls.length === 1) throw Error("timeout");
    return Response.json(
      { charged: true },
      { status: 202, headers: { "retry-after": "1" } },
    );
  });
  await assert.rejects(sendSaved(p.directory, p.paymentId), /timeout/);
  await assert.rejects(
    preparePayment({ ...p, body: { ...body, id: 2 } }),
    /EEXIST/,
  );
  assert.equal((await sendSaved(p.directory, p.paymentId)).retryAfter, "1");
  assert.equal(calls[0].init.redirect, "error");
  assert.deepEqual(calls[0].init.headers, calls[1].init.headers);
  assert.equal(calls[0].init.body, calls[1].init.body);
  await sendSaved(p.directory, p.paymentId, randomUUID());
  assert.equal(calls[2].init.method, "GET");
  assert.deepEqual(
    calls[2].init.headers["payment-signature"],
    calls[0].init.headers["payment-signature"],
  );
  await assert.rejects(sendSaved(p.directory, "../other"));
  await assert.rejects(
    sendSaved(p.directory, p.paymentId, "https://example.com"),
  );
});
test("quoted purchase checks price, expiry, wallet, recipient, terms and transaction permission", async (t) => {
  const p = await fixture(t);
  const offer = {
    x402Version: 2,
    accepts: [
      { ...template, amount: "3", extra: { ...extra, solidrpcQuote: "offer" } },
    ],
    quote: {
      amountUnits: "3",
      requestHash: requestHash(1, body),
      priceVersion: "v",
      termsRevision: "terms",
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    },
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(offer, { status: 402 }),
  );
  await preparePayment({ ...p, offer: await quote(1, body, capabilities) });
  for (const diff of [
    { termsRevision: "other" },
    { amount: "4" },
    { ceiling: "2" },
    { channelId: "0x00" },
    { body: { ...body, method: "eth_sendRawTransaction" } },
    { offer: { ...offer, quote: { ...offer.quote, expiresAt: "2000-01-01" } } },
    {
      offer: {
        ...offer,
        accepts: [{ ...offer.accepts[0], payTo: config.payer }],
      },
    },
  ]) {
    await assert.rejects(
      preparePayment({ ...p, paymentId: randomUUID(), offer, ...diff }),
    );
  }
});
test("free recovery signs the exact seven lines for latest and specific lookups", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://rpc.solidrpc.io/x402/batch/read-session");
    const b = JSON.parse(init.body);
    const message = [
      "SolidRPC private RPC receipt lookup",
      "https://rpc.solidrpc.io",
      "eip155:8453",
      channelId,
      b.paymentId,
      b.requestHash,
      b.expires,
    ].join("\n");
    assert.ok(
      await verifyMessage({
        address: account.address,
        message,
        signature: b.signature,
      }),
    );
    return Response.json({ charged: "17", busy: true });
  });
  for (const args of [[], [randomUUID(), requestHash(1, body)]])
    assert.equal(
      (await recoverChannel(account, config, ...args)).charged,
      "17",
    );
});
test("MCP submission needs explicit directory access and writable mode, and preserves funding errors", async (t) => {
  const p = await fixture(t);
  await preparePayment(p);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ code: "channel_funding_required" }, { status: 402 }),
  );
  const old = process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR;
  try {
    for (const [enabled, readOnly] of [
      [false, false],
      [true, true],
      [true, false],
    ]) {
      if (enabled) process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR = p.directory;
      else delete process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR;
      const server = managementServer({ readOnly });
      const client = new Client({ name: "test", version: "1" });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await Promise.all([client.connect(a), server.connect(b)]);
      try {
        const found = (await client.listTools()).tools.some(
          (x) => x.name === "solidrpc_x402_submit",
        );
        assert.equal(found, enabled && !readOnly);
        if (found) {
          const result = await client.callTool({
            name: "solidrpc_x402_submit",
            arguments: { paymentId: p.paymentId },
          });
          assert.deepEqual(JSON.parse(result.content[0].text), {
            status: 402,
            retryAfter: null,
            data: { code: "channel_funding_required" },
          });
        }
      } finally {
        await client.close();
        await server.close();
      }
    }
  } finally {
    if (old === undefined) delete process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR;
    else process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR = old;
  }
});
test("channel lookup refuses a separate payer authorizer before signing or sending", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({}),
  );
  const sign = t.mock.method(account, "signMessage");
  await assert.rejects(
    recoverChannel(account, {
      ...config,
      payerAuthorizer: "0x" + "33".repeat(20),
    }),
    /one wallet key as both payer and payer authorizer/,
  );
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(sign.mock.callCount(), 0);
});
test("missing payment directory and non-JSON free replies explain themselves", async (t) => {
  await assert.rejects(
    sendSaved(undefined, randomUUID()),
    /SOLIDRPC_APPROVED_PAYMENTS_DIR/,
  );
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("<html>busy</html>", { status: 503 }),
  );
  await assert.rejects(
    liveCapabilities(),
    /Invalid response from SolidRPC \(HTTP 503\)/,
  );
});
test("MCP wallet tools return local refusals and keep payment guidance for submission only", async (t) => {
  const p = await fixture(t);
  await preparePayment(p);
  const old = process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR;
  process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR = p.directory;
  const server = walletServer(false);
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  const text = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, true);
    return result.content[0].text;
  };
  let reply = () => {
    throw Error("offline");
  };
  const fetch = t.mock.method(globalThis, "fetch", async () => reply());
  try {
    assert.match(
      await text("solidrpc_x402_quote", {
        chainId: 1,
        body: { ...body, method: "eth_sendRawTransaction", params: ["0x00"] },
      }),
      /Quote signed transactions locally/,
    );
    assert.equal(
      await text("solidrpc_x402_quote", { chainId: 1, body }),
      "Free request failed. No payment was involved. Retry later.",
    );
    reply = () => Response.json(capabilities);
    assert.match(
      await text("solidrpc_x402_quote", { chainId: 1, body }),
      /Expected a payable quote/,
    );
    assert.match(
      await text("solidrpc_x402_submit", { paymentId: randomUUID() }),
      /No saved payment with this ID/,
    );
    const before = fetch.mock.callCount();
    const id = randomUUID();
    const file = join(p.directory, id + ".json");
    const submit = () => text("solidrpc_x402_submit", { paymentId: id });
    await writeFile(file, '{"private_material":', { mode: 0o600 });
    const invalid = await submit();
    assert.match(invalid, /invalid JSON.*Nothing was sent on this attempt/);
    assert.doesNotMatch(invalid, /private_material/);
    await writeFile(file, "null");
    assert.match(await submit(), /Saved payment mismatch.*Nothing was sent/);
    if (process.platform !== "win32") {
      await chmod(file, 0o644);
      assert.match(await submit(), /private permissions.*Nothing was sent/);
    }
    assert.equal(fetch.mock.callCount(), before);
    reply = () => {
      throw Object.assign(Error("transport"), { code: "ENOENT" });
    };
    assert.match(
      await text("solidrpc_x402_submit", { paymentId: p.paymentId }),
      /uncertain payment/,
    );
    reply = () => {
      throw Error("offline");
    };
    assert.match(
      await text("solidrpc_x402_submit", { paymentId: p.paymentId }),
      /uncertain payment, recover the original ID/,
    );
  } finally {
    await client.close();
    await server.close();
    if (old === undefined) delete process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR;
    else process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR = old;
  }
});
