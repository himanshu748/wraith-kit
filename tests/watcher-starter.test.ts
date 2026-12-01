import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyAudit } from '@wraith-kit/skeleton/core';
import { expect, test } from 'vitest';
import { watcherStarterRoute } from '../scripts/watcher-starter.js';

test('refuses to follow the local audit journal symlink', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wraith-starter-link-'));
  try {
    const script = await watcherStarterRoute(new URL('https://demo.test/starter/download'))!.text();
    writeFileSync(join(dir, 'watcher.mjs'), script);
    writeFileSync(join(dir, 'notes.txt'), 'source');
    writeFileSync(join(dir, 'target'), '');
    symlinkSync('target', join(dir, '.wraith-notes.txt.ndjson'));
    const run = spawnSync(process.execPath, ['watcher.mjs'], { cwd: dir, encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('journal symlink');
    expect(readFileSync(join(dir, 'target'), 'utf8')).toBe('');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('download contains the verified sample and runs as a real read-only watcher', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wraith-starter-test-'));
  try {
    const download = watcherStarterRoute(new URL('https://demo.test/starter/download?source=status.txt'))!;
    expect(download.headers.get('content-disposition')).toContain('wraith-watcher.mjs');
    writeFileSync(join(dir, 'wraith-watcher.mjs'), await download.text());
    const run = (...args: string[]) => execFileSync(process.execPath, ['wraith-watcher.mjs', ...args], { cwd: dir, encoding: 'utf8' });
    expect(JSON.parse(run('--example'))).toMatchObject({ seq: 1, type: 'watcher-configured', references: ['status.txt'] });
    writeFileSync(join(dir, 'status.txt'), 'before');
    expect(JSON.parse(run())).toMatchObject({ seq: 1, type: 'file-observed', references: ['status.txt'] });
    expect(run()).toBe('');
    writeFileSync(join(dir, 'status.txt'), 'after');
    expect(JSON.parse(run())).toMatchObject({ seq: 2 });
    expect(readFileSync(join(dir, 'status.txt'), 'utf8')).toBe('after');
    const key = readFileSync(join(dir, '.wraith-status.txt.key'), 'utf8');
    const journal = readFileSync(join(dir, '.wraith-status.txt.ndjson'), 'utf8').trim();
    expect(verifyAudit(journal.split('\n').map((line) => JSON.parse(line)), key)).toMatchObject({ valid: true, seq: 2 });
    expect(watcherStarterRoute(new URL('https://demo.test/starter/download?source=../anything'))!.status).toBe(400);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
