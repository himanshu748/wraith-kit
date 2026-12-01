import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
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
    const run = spawnSync(process.execPath, ['watcher.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, WRAITH_SIGNING_KEY: 'test-key' } });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('journal symlink');
    expect(readFileSync(join(dir, 'target'), 'utf8')).toBe('');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('does not append while another observer holds the journal lock', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wraith-starter-locked-'));
  try {
    const script = await watcherStarterRoute(new URL('https://demo.test/starter/download'))!.text();
    writeFileSync(join(dir, 'watcher.mjs'), script);
    writeFileSync(join(dir, 'notes.txt'), 'source');
    const lock = join(dir, '.wraith-notes.txt.ndjson.lock');
    writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() }));
    const run = spawnSync(process.execPath, ['watcher.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, WRAITH_SIGNING_KEY: 'test-key' } });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('Journal is locked');
    expect(readdirSync(dir)).not.toContain('.wraith-notes.txt.ndjson');
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 120_000);
    utimesSync(lock, old, old);
    const retry = spawnSync(process.execPath, ['watcher.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, WRAITH_SIGNING_KEY: 'test-key' } });
    expect(retry.status).toBe(0);
    expect(retry.stderr).toContain('Reclaimed a stale journal lock');
    expect(JSON.parse(retry.stdout)).toMatchObject({ seq: 1 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('download contains the verified sample and runs as a real read-only watcher', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wraith-starter-test-'));
  try {
    const home = join(dir, 'home');
    const workspace = join(dir, 'workspace');
    mkdirSync(home);
    mkdirSync(workspace);
    const download = watcherStarterRoute(new URL('https://demo.test/starter/download?source=status.txt'))!;
    expect(download.headers.get('content-disposition')).toContain('wraith-watcher.mjs');
    writeFileSync(join(workspace, 'wraith-watcher.mjs'), await download.text());
    const run = (...args: string[]) => execFileSync(process.execPath, ['wraith-watcher.mjs', ...args], { cwd: workspace, encoding: 'utf8', env: { ...process.env, HOME: home, WRAITH_SIGNING_KEY: '' } });
    expect(JSON.parse(run('--example'))).toMatchObject({ seq: 1, type: 'watcher-configured', references: ['status.txt'] });
    writeFileSync(join(workspace, 'status.txt'), 'before');
    expect(JSON.parse(run())).toMatchObject({ seq: 1, type: 'file-observed', references: ['status.txt'] });
    expect(run()).toBe('');
    writeFileSync(join(workspace, 'status.txt'), 'after');
    expect(JSON.parse(run())).toMatchObject({ seq: 2 });
    expect(readFileSync(join(workspace, 'status.txt'), 'utf8')).toBe('after');
    expect(readdirSync(workspace).some((name) => name.endsWith('.key'))).toBe(false);
    const [name] = readdirSync(home);
    expect(name).toMatch(/^\.wraith-watcher-/);
    const path = join(home, name!);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    const key = readFileSync(path, 'utf8');
    if (process.platform !== 'win32') {
      chmodSync(path, 0o644);
      const setup = 'data:text/javascript,' + encodeURIComponent("Object.defineProperty(process, 'platform', { value: 'win32' });");
      const simulated = spawnSync(process.execPath, ['--import', setup, 'wraith-watcher.mjs'], { cwd: workspace, encoding: 'utf8', env: { ...process.env, HOME: home, WRAITH_SIGNING_KEY: '' } });
      expect(simulated.status).toBe(0);
      chmodSync(path, 0o600);
    }
    const rejected = spawnSync(process.execPath, ['wraith-watcher.mjs'], { cwd: workspace, encoding: 'utf8', env: { ...process.env, HOME: workspace, WRAITH_SIGNING_KEY: '' } });
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain('inside the watched directory');
    unlinkSync(join(workspace, 'status.txt'));
    expect(JSON.parse(run())).toMatchObject({ seq: 3, type: 'file-absent' });
    expect(run()).toBe('');
    writeFileSync(join(workspace, 'status.txt'), 'after');
    expect(JSON.parse(run())).toMatchObject({ seq: 4, type: 'file-observed' });
    const journal = readFileSync(join(workspace, '.wraith-status.txt.ndjson'), 'utf8').trim();
    expect(verifyAudit(journal.split('\n').map((line) => JSON.parse(line)), key)).toMatchObject({ valid: true, seq: 4 });
    const moved = join(dir, 'moved');
    renameSync(workspace, moved);
    writeFileSync(join(moved, 'status.txt'), 'moved contents');
    const afterMove = spawnSync(process.execPath, ['wraith-watcher.mjs'], { cwd: moved, encoding: 'utf8', env: { ...process.env, HOME: home, WRAITH_SIGNING_KEY: '' } });
    expect(afterMove.status).toBe(0);
    expect(verifyAudit([...journal.split('\n').map((line) => JSON.parse(line)), JSON.parse(afterMove.stdout)], key))
      .toMatchObject({ valid: true, seq: 5 });
    expect(watcherStarterRoute(new URL('https://demo.test/starter/download?source=../anything'))!.status).toBe(400);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
