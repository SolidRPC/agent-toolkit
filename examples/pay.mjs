import { randomUUID } from "node:crypto";
import {
  capabilities,
  preparePayment,
  quote,
  sendSaved,
} from "../src/x402.mjs";
import { wallet } from "./wallet.mjs";

const [mode, amount, ceiling, termsRevision, confirm] = process.argv.slice(2);
if (
  !["quoted", "self", "parallel"].includes(mode) ||
  !termsRevision ||
  confirm !== "--pay"
)
  throw Error(
    "Usage: node examples/pay.mjs quoted|self|parallel PRICE_PER_CALL CHANNEL_CEILING TERMS_REVISION --pay",
  );
const directory = process.env.SOLIDRPC_APPROVED_PAYMENTS_DIR;
const channel = await wallet();
const c = await capabilities();
const chainId = 8453;
const calls = mode === "parallel" ? 2 : 1;
const results = await Promise.allSettled(
  Array.from({ length: calls }, async (_, i) => {
    const body = {
      jsonrpc: "2.0",
      id: i + 1,
      method: "eth_blockNumber",
      params: [],
    };
    const offer = mode === "quoted" ? await quote(chainId, body, c) : undefined;
    const paymentId = randomUUID();
    const saved = await preparePayment({
      ...channel,
      chainId,
      body,
      paymentId,
      directory,
      amount,
      ceiling,
      termsRevision,
      offer,
      capabilities: c,
    });
    console.log(JSON.stringify(saved));
    const result = await sendSaved(directory, paymentId);
    console.log(JSON.stringify({ paymentId, ...result }));
    if (result.status !== 200) process.exitCode = 1;
  }),
);
if (results.some((r) => r.status === "rejected")) {
  console.error(
    "A call could not finish. Check approvals and recover saved payments before starting another purchase.",
  );
  process.exitCode = 1;
}
