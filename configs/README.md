# MCP configuration

Replace the absolute path placeholders with your local checkout and private token file. Run `npm ci --ignore-scripts` in that checkout first. Use a management `sa_` token, never an RPC `ak_` key.

- Codex: merge `codex.toml` into the MCP section of your local config. The alternative `codex-remote.toml` connects directly and reads the token from the process environment.
- Claude Desktop: merge `stdio.json` into your local MCP configuration. Restart the client after editing.
- Claude Code: use `claude mcp add --transport stdio solidrpc --env SOLIDRPC_TOKEN_FILE=/absolute/private/solidrpc-management.key -- node /absolute/path/to/agent-toolkit/src/cli.mjs mcp`.
- Cursor: merge `stdio.json` into `.cursor/mcp.json` or the user MCP configuration. A project file should contain only paths, never token contents.

After connecting, list tools and call `solidrpc_networks`. A fresh session should reconnect with the saved credential. If access was revoked, obtain a new delegation from the owner.

Add `SOLIDRPC_READ_ONLY=1` to the local server environment when only reads are needed. Do not enable automatic approval of mutation tools merely to install this integration.

## Hosted Streamable HTTP

Set the server URL to `https://api.solidrpc.io/agent/mcp` and configure `Authorization: Bearer <management-token>` using your client's private credential settings. Use a scoped SolidRPC `sa_` management token. For Codex, [codex-remote.toml](codex-remote.toml) reads the token from `SOLIDRPC_TOKEN` in the Codex process environment.

If your client only supports OAuth for remote servers, use a local stdio configuration. The `SOLIDRPC_READ_ONLY` setting applies to the local process. Use a token with read-only scopes for a read-only hosted session.

## Installed npm package

Follow the [npm installation instructions](../README.md#install-the-account-cli-and-mcp-server), then use `solidrpc` as the MCP command with `mcp` as its only argument. Keep the same token-file environment setting. If a desktop app cannot find global npm binaries, use the absolute path reported by `command -v solidrpc` on POSIX or `where solidrpc` on Windows.

For Claude Code:

```sh
claude mcp add --transport stdio solidrpc --env SOLIDRPC_TOKEN_FILE=/absolute/private/solidrpc-management.key -- solidrpc mcp
```

For Claude Desktop and Cursor:

```json
{
  "mcpServers": {
    "solidrpc": {
      "command": "solidrpc",
      "args": ["mcp"],
      "env": {"SOLIDRPC_TOKEN_FILE": "/absolute/private/solidrpc-management.key"}
    }
  }
}
```

For Codex:

```toml
[mcp_servers.solidrpc]
command = "solidrpc"
args = ["mcp"]

[mcp_servers.solidrpc.env]
SOLIDRPC_TOKEN_FILE = "/absolute/private/solidrpc-management.key"
```
