# SolidRPC agent toolkit 0.1.4

- Pay from a funded Base channel using the new JavaScript SDK entry point `@solidrpc/agent/x402`. Use a quote or send the known price directly.
- Run parallel calls, keep signed requests locally for safe retries and recover the channel total after a restart.
- Check prices from the CLI or local MCP without an account. Optionally let local MCP submit payments you already signed.
- Refresh the installed skill for current spending limits, receipt deadlines and retry instructions.
- Update dependencies and check compatibility with the live API weekly using free requests.

Install with `npm install @solidrpc/agent@0.1.4` or use `npm install -g @solidrpc/agent@0.1.4` for the CLI. See the [examples](https://github.com/SolidRPC/agent-toolkit/tree/v0.1.4/examples). Signing stays in your wallet. Funding and withdrawal still require separate wallet actions.
