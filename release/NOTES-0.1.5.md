# SolidRPC agent toolkit 0.1.5

Pay for RPC calls from a funded channel using the JavaScript SDK, CLI or local MCP tools. The SDK supports parallel calls, direct pricing, quotes and channel recovery.

- The SDK signs requests for 150 seconds. Send before any earlier quote expiry.
- The guide and skill explain all three HTTP 410 errors and when it is safe to sign again.
- Local MCP reports unreadable or damaged payment files without exposing their contents. An earlier submission may still need a lookup.
- Channel lookup checks that the same wallet acts as payer and payer authorizer before asking for a signature.

See the [examples](https://github.com/SolidRPC/agent-toolkit/tree/v0.1.5/examples). Refresh your installed skill to get the new instructions.
