import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createWinnerStore } from '../../sharp-service/handlers/winner-forecasts.js';

test('read-only winner status tolerates a slow healthy RPC without spending a collection-phase budget', async () => {
  const server = http.createServer((req, res) => {
    assert.equal(req.url, '/rest/v1/rpc/winner_research_status');
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify({ status: 'RESEARCH_NOT_CLEARED', productionEligible: false }));
    }, 400);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const store = createWinnerStore({
      env: { SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_SERVICE_ROLE_KEY: 'test-secret' },
      // Scale the real deadlines equally to keep this integration regression quick.
      deadlineSignal: ms => AbortSignal.timeout(ms / 10)
    });
    const result = await store.status();
    assert.equal(result.status, 'RESEARCH_NOT_CLEARED');
    assert.equal(result.productionEligible, false);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
