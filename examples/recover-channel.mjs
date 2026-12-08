import { recoverChannel } from "../src/x402.mjs";
import { wallet } from "./wallet.mjs";
const { account, config } = await wallet();
const args = process.argv.slice(2);
if (![0, 2].includes(args.length))
  throw Error("Supply both payment ID and request hash, or neither");
const state = await recoverChannel(account, config, ...args);
const { charged, busy, reserved, inFlightCalls, pendingIds, operation } = state;
console.log(
  JSON.stringify(
    {
      charged,
      busy,
      reserved,
      inFlightCalls,
      pendingIds,
      status: operation?.status,
      receiptId: operation?.id,
    },
    null,
    2,
  ),
);
