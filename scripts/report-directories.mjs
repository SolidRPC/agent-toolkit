import {readFile} from 'node:fs/promises';

const {version} = JSON.parse(await readFile('server.json'));
const urls = [
  "https://glama.ai/mcp/servers/SolidRPC/agent-toolkit",
  "https://hostedmcp.org/servers/solidrpc/agent-toolkit",
  "https://agentsbytask.com/tools/io-solidrpc-agent",
  "https://protocolprobe.com/mcp/servers/io.solidrpc/agent",
  "https://agentsindex.org/agents/io-solidrpc-agent/",
  "https://mcpfield.com/en/servers/io-solidrpc-agent",
  "https://serverdex.io/server/io-solidrpc-agent",
  "https://angskills.com/k/solidrpc",
  "https://glama.ai/mcp/connectors/io.solidrpc/agent",
  "https://skills.sh/solidrpc/agent-toolkit/solidrpc",
  "https://mcptry.com/servers/io.solidrpc/agent",
  "https://mcprush.com/solidrpc/solidrpc-mcp",
  "https://github.com/punkpeye/awesome-mcp-servers/pull/18584"
];
console.log('## Directory checks for ' + version);
console.log('Page mentions can include old releases. Verify runtime and installation separately.');
const rows = await Promise.all(urls.map(async url => {
  try {
    const response = await fetch(url, {signal:AbortSignal.timeout(15000)});
    if (!response.ok) return '- ' + url + ' unavailable (HTTP ' + response.status + ')';
    const page = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<[^>]*>/g,'');
    const versions = [...new Set(page.match(/\b0\.\d+\.\d+\b/g) ?? [])];
    const state = versions.includes(version) ? 'target mentioned' : versions.length ? '**possibly stale**' : 'version unknown';
    return '- ' + url + ' ' + state + ' ' + versions.slice(0,8).join(', ');
  } catch {
    return '- ' + url + ' unavailable';
  }
}));
console.log(rows.join('\n'));
