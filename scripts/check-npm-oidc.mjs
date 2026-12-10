import assert from 'node:assert/strict';

const url = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
url.searchParams.set('audience', 'npm:registry.npmjs.org');
async function request(endpoint, token, method) {
  const response = await fetch(endpoint, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {Authorization: 'Bearer ' + token, Accept: 'application/json'}
  });
  console.log(new URL(endpoint).hostname, method, response.status);
  if (!response.ok) throw Error('OIDC request rejected. Check publisher identity and permissions.');
  return response.json();
}
const {value} = await request(url, process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, 'GET');
const claims = JSON.parse(Buffer.from(value.split('.')[1], 'base64url'));
assert.equal(claims.repository, 'SolidRPC/agent-toolkit');
assert.equal(claims.workflow_ref, 'SolidRPC/agent-toolkit/.github/workflows/publish.yml@refs/heads/main');
assert.equal(claims.environment, 'npm-production');
assert.equal(claims.aud, 'npm:registry.npmjs.org');
const result = await request('https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/@solidrpc%2fagent', value, 'POST');
assert.ok(result.token);
console.log('Package token exchange succeeded. No package was uploaded by this check.');
