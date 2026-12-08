import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { readPrivate } from "../src/storage.mjs";

export async function wallet() {
  const { SOLIDRPC_SIGNER_MODULE: signer, SOLIDRPC_CHANNEL_FILE: file } =
    process.env;
  if (!signer || !file)
    throw Error(
      "Set SOLIDRPC_SIGNER_MODULE and SOLIDRPC_CHANNEL_FILE. See examples/README.md",
    );
  const { default: account } = await import(pathToFileURL(resolve(signer)));
  const { config, channelId } = JSON.parse(await readPrivate(file));
  return { account, config, channelId };
}
