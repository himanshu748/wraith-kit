import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';

test('the production Vercel bundle boots and serves health and both replay results', () => {
  const directory = mkdtempSync(join(process.cwd(), 'node_modules', '.wraith-vercel-'));
  try {
    const bundle = join(directory, 'server.mjs');
    execFileSync(process.execPath, ['scripts/build-vercel.mjs', bundle]);
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { pathToFileURL } from 'node:url';
      process.env.WRAITH_HOSTED_SECRET = 'fictional-bundle-smoke-test-value';
      process.env.BLOB_STORE_ID = 'fixture';
      const { default: handler } = await import(pathToFileURL(process.argv[1]));
      const get = path => handler.fetch(new Request('https://demo.test' + path));
      const health = await get('/health');
      assert.equal(health.status, 200);
      assert.equal(await health.text(), 'ok');
      const replay = await get('/approval-replay?run=1');
      assert.equal(replay.status, 200);
      assert.equal((await replay.text()).match(/Audit chain verified/g)?.length, 2);
    `, bundle], { timeout: 10_000 });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
