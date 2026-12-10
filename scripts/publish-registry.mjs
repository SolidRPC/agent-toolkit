import assert from 'node:assert/strict';
import {sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const manifest = JSON.parse(await readFile('server.json'));
assert.equal(manifest.name, 'io.solidrpc/agent');
const base = 'https://registry.modelcontextprotocol.io';
const path = '/v0.1/servers/io.solidrpc%2Fagent/versions/';
const request = (route, options) => fetch(base + route, {...options, redirect:'error', signal:AbortSignal.timeout(30000)});
const post = (body, headers={}) => ({method:'POST', headers:{'Content-Type':'application/json', ...headers}, body:JSON.stringify(body)});
const existing = await request(path + manifest.version);
if (existing.status === 404) {
  if (!process.env.REGISTRY_KEY) throw Error('Configure the protected MCP_REGISTRY_SIGNING_KEY environment secret');
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const signed_timestamp = sign(null, Buffer.from(timestamp), process.env.REGISTRY_KEY).toString('hex');
  const auth = await request('/v0/auth/dns', post({domain:'solidrpc.io', timestamp, signed_timestamp}));
  assert.equal(auth.status, 200);
  const {registry_token} = await auth.json();
  assert.ok(registry_token);
  const result = await request('/v0.1/publish', post(manifest, {Authorization:'Bearer ' + registry_token}));
  assert.ok(result.ok, 'Registry publication failed with HTTP ' + result.status);
} else assert.equal(existing.status, 200);
const {server} = await (await request(path + 'latest')).json();
assert.equal(server.version, manifest.version);
for (const pkg of server.packages) for (const variable of pkg.environmentVariables ?? []) variable.isRequired ??= false;
assert.deepEqual(server.packages, manifest.packages);
assert.deepEqual(server.remotes, manifest.remotes);
