import { createHash, randomUUID } from "node:crypto";
import { mkdir, lstat, open, link, unlink } from "node:fs/promises";
import path from "node:path";
import { computeChannelId } from "@x402/evm/batch-settlement";
import { readPrivate } from "./storage.mjs";

const origin = "https://rpc.solidrpc.io";
const base = origin + "/x402/batch";
const network = "eip155:8453";
const usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const domain = {
  name: "x402 Batch Settlement",
  version: "1",
  chainId: 8453,
  verifyingContract: "0x4020074e9dF2ce1deE5A9C1b5c3f541D02a10003",
};
const fields = (spec) =>
  spec.split(",").map((pair) => {
    const [type, name] = pair.split(" ");
    return { type, name };
  });
export const AUTHORIZATION_LIFETIME_MS = 150000;
function check(ok, message) {
  if (!ok)
    throw Object.assign(new Error(message), { code: "rejected_locally" });
}
function units(n) {
  check(
    typeof n === "string" &&
      /^[1-9][0-9]{0,38}$/.test(n) &&
      BigInt(n) < 2n ** 128n,
    "Use positive integer unit strings",
  );
  return BigInt(n);
}
function sorted(v) {
  if (Array.isArray(v)) return v.map(sorted);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, sorted(v[k])]),
  );
}
const digest = (value) =>
  createHash("sha256")
    .update(JSON.stringify(sorted(value)))
    .digest("hex");
export const requestHash = (chainId, body) => digest({ chainId, body });
function endpoint(chainId) {
  check(Number.isSafeInteger(chainId) && chainId > 0, "Invalid RPC chain ID");
  return base + "/evm/" + chainId;
}
async function request(url, body, header) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (header) headers["payment-signature"] = header;
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(45000),
  });
  const data = await response.json().catch(() => {
    throw new Error(
      header
        ? "Invalid RPC response. Recover any submitted payment before retrying"
        : "Invalid response from SolidRPC (HTTP " + response.status + ")",
    );
  });
  return {
    status: response.status,
    retryAfter: response.headers.get("retry-after"),
    data,
  };
}
export async function capabilities() {
  const { status, data: c } = await request(base + "/capabilities");
  check(
    status === 200 &&
      c.enabled &&
      c.scheme === "batch-settlement" &&
      c.paymentNetwork === network &&
      c.asset?.toLowerCase() === usdc &&
      c.priceUnit === "0.000001 USDC",
    "Check live payment availability and terms",
  );
  return c;
}
function validate(c, a) {
  check(
    a?.scheme === c.scheme &&
      a.network === network &&
      a.asset?.toLowerCase() === usdc &&
      a.payTo?.toLowerCase() === c.recipient.toLowerCase() &&
      a.extra?.withdrawDelay === c.withdrawDelaySeconds,
    "Offer does not match the live channel terms",
  );
  units(a.amount);
}
export async function quote(chainId, body, c) {
  c ??= await capabilities();
  const { status, data } = await request(endpoint(chainId), body);
  const a = data.accepts?.[0],
    q = data.quote;
  check(
    status === 402 && data.x402Version === 2 && q && a?.extra?.solidrpcQuote,
    "Expected a payable quote",
  );
  validate(c, a);
  check(
    q.requestHash === requestHash(chainId, body) &&
      q.amountUnits === a.amount &&
      q.termsRevision === c.termsRevision &&
      q.priceVersion === c.priceVersion &&
      Date.parse(q.expiresAt) > Date.now(),
    "Quote does not match the request, terms or price version, or has expired",
  );
  return data;
}
export async function recoverChannel(
  account,
  config,
  paymentId = "latest",
  hash = "latest",
) {
  check(
    account.address.toLowerCase() === config.payer.toLowerCase(),
    "Use the channel payer",
  );
  check(
    config.payer.toLowerCase() === config.payerAuthorizer.toLowerCase(),
    "Channel lookup needs one wallet key as both payer and payer authorizer",
  );
  const channelId = computeChannelId(config, 8453).toLowerCase();
  const expires = Date.now() + 30000;
  const message = [
    "SolidRPC private RPC receipt lookup",
    origin,
    network,
    channelId,
    paymentId,
    hash,
    String(expires),
  ].join("\n");
  const signature = await account.signMessage({ message });
  const response = await request(base + "/read-session", {
    wallet: account.address,
    salt: config.salt,
    paymentId,
    requestHash: hash,
    expires,
    signature,
  });
  check(
    response.status === 200,
    "Channel lookup failed. Check the clock, payer and saved identifiers",
  );
  return response.data;
}
function filename(directory, id) {
  check(
    typeof id === "string" &&
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),
    "Use the original payment UUID",
  );
  check(
    typeof directory === "string" && path.isAbsolute(directory),
    "Use an absolute private payment directory. The CLI and MCP read SOLIDRPC_APPROVED_PAYMENTS_DIR",
  );
  return path.join(directory, id + ".json");
}
async function privateDirectory(directory) {
  const info = await lstat(directory);
  check(
    info.isDirectory() &&
      (process.platform === "win32" ||
        (info.uid === process.getuid() && !(info.mode & 0o077))),
    "Use a private payment directory",
  );
}
async function persist(directory, id, record) {
  const file = filename(directory, id);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await privateDirectory(directory);
  const temp = file + "." + randomUUID();
  const handle = await open(temp, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(record));
    await handle.sync();
    await link(temp, file);
    if (process.platform !== "win32") {
      const dir = await open(directory, "r");
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
    }
  } finally {
    await handle.close();
    await unlink(temp);
  }
}
export async function preparePayment({
  account,
  config,
  channelId,
  chainId,
  body,
  amount,
  ceiling,
  termsRevision,
  directory,
  paymentId,
  offer,
  capabilities: c,
  allowTransaction = false,
}) {
  check(process.env.SOLIDRPC_READ_ONLY !== "1", "Read-only session");
  filename(directory, paymentId);
  const url = endpoint(chainId);
  body = JSON.parse(JSON.stringify(body));
  config = Object.fromEntries(
    [
      "payer",
      "payerAuthorizer",
      "receiver",
      "receiverAuthorizer",
      "token",
      "withdrawDelay",
      "salt",
    ].map((k) => [k, config[k]]),
  );
  offer = structuredClone(offer);
  c = structuredClone(c ?? (await capabilities()));
  const hash = requestHash(chainId, body);
  const calls = Array.isArray(body) ? body : [body];
  check(
    c.enabled &&
      c.parallelPayments?.extension === "solidrpc-parallel" &&
      c.termsRevision === termsRevision &&
      c.paymentNetwork === network &&
      c.asset.toLowerCase() === usdc &&
      c.priceUnit === "0.000001 USDC",
    "Check current terms and parallel support",
  );
  const methods = c.networks.find((n) => n.chainId === chainId)?.methods;
  check(
    calls.length &&
      calls.length <= c.limits.batchItems &&
      calls.every(
        (x) =>
          methods?.includes(x.method) &&
          x.id != null &&
          (x.method !== "eth_sendRawTransaction" || allowTransaction === true),
      ),
    "Unsupported request or missing transaction approval",
  );
  check(
    units(amount) <= units(ceiling),
    "Price exceeds the approved lifetime ceiling",
  );
  const accepted = offer
    ? offer.accepts[0]
    : { ...c.selfPricing?.acceptedTemplate, amount };
  validate(c, accepted);
  check(accepted.amount === amount, "Price differs from approval");
  if (offer) {
    check(
      offer.x402Version === 2 &&
        accepted.extra.solidrpcQuote &&
        offer.quote.requestHash === hash &&
        offer.quote.amountUnits === amount &&
        Date.parse(offer.quote.expiresAt) > Date.now() &&
        offer.quote.termsRevision === termsRevision &&
        offer.quote.priceVersion === c.priceVersion,
      "Invalid or expired quote",
    );
  } else {
    check(
      accepted.extra.solidrpcPricing === "self" &&
        accepted.extra.solidrpcTermsRevision === termsRevision &&
        accepted.extra.solidrpcPriceVersion === c.priceVersion,
      "Check current self-pricing support",
    );
  }
  check(
    computeChannelId(config, 8453).toLowerCase() === channelId.toLowerCase() &&
      config.payerAuthorizer.toLowerCase() === account.address.toLowerCase() &&
      config.receiver.toLowerCase() === accepted.payTo.toLowerCase() &&
      config.receiverAuthorizer.toLowerCase() ===
        accepted.extra.receiverAuthorizer.toLowerCase() &&
      config.token.toLowerCase() === usdc &&
      config.withdrawDelay === accepted.extra.withdrawDelay,
    "Check saved channel and signer",
  );
  const sign = (primaryType, spec, message) =>
    account.signTypedData({
      domain: { ...domain },
      primaryType,
      types: { [primaryType]: fields(spec) },
      message,
    });
  const voucher = { channelId, maxClaimableAmount: ceiling };
  const signature = await sign(
    "Voucher",
    "bytes32 channelId,uint128 maxClaimableAmount",
    { ...voucher },
  );
  const expiresAt = Date.now() + AUTHORIZATION_LIFETIME_MS;
  const authorization = await sign(
    "SolidRPCRequest",
    "bytes32 channelId,string paymentId,bytes32 requestHash,bytes32 requirementsHash,uint128 maxClaimableAmount,uint64 expiresAt",
    {
      ...voucher,
      paymentId,
      requestHash: "0x" + hash,
      requirementsHash: "0x" + digest(accepted),
      expiresAt,
    },
  );
  const payment = {
    x402Version: 2,
    resource: { url, mimeType: "application/json" },
    accepted,
    payload: {
      type: "voucher",
      channelConfig: config,
      voucher: { ...voucher, signature },
    },
    extensions: {
      "payment-identifier": { info: { id: paymentId } },
      "solidrpc-parallel": { info: { expiresAt, signature: authorization } },
    },
  };
  await persist(directory, paymentId, {
    chainId,
    body,
    requestHash: hash,
    payment,
  });
  return { paymentId, requestHash: hash, amount, expiresAt };
}
export async function sendSaved(directory, paymentId, receiptId) {
  check(
    process.env.SOLIDRPC_READ_ONLY !== "1" || receiptId !== undefined,
    "Read-only session",
  );
  const file = filename(directory, paymentId);
  let saved;
  try {
    await privateDirectory(directory);
    saved = JSON.parse(await readPrivate(file));
  } catch (error) {
    if (error?.code === "ENOENT")
      check(
        false,
        "No saved payment with this ID in the approved directory. Nothing was sent on this attempt.",
      );
    if (error instanceof SyntaxError)
      check(
        false,
        "The saved payment contains invalid JSON. Restore the original file. Nothing was sent on this attempt.",
      );
    check(
      false,
      "Cannot read the saved payment. Check file ownership and private permissions on the directory and file. Nothing was sent on this attempt.",
    );
  }
  const { chainId, body, payment, requestHash: hash } = saved ?? {};
  check(
    payment?.extensions?.["payment-identifier"]?.info?.id === paymentId &&
      hash === requestHash(chainId, body),
    "Saved payment mismatch. Nothing was sent on this attempt.",
  );
  const header = Buffer.from(JSON.stringify(payment)).toString("base64");
  if (receiptId !== undefined) {
    check(
      typeof receiptId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(receiptId),
      "Invalid receipt ID",
    );
    return request(base + "/receipts/" + receiptId, undefined, header);
  }
  return request(endpoint(chainId), body, header);
}
