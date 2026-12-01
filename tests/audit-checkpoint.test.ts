import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { createRuntime } from '../scripts/runtime.js';

const run = promisify(execFile);

it('summarizes verified audit activity without exposing entries or accepting tampered counts', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'wraith-audit-summary-'));
  try {
    const dataDir = join(workspace, 'journal');
    const configDir = join(workspace, 'config');
    const runtime = await createRuntime('todo-afterlife', { dataDir, configDir });
    const summary = () => run(process.execPath, ['--import', 'tsx', 'scripts/audit.ts', 'todo-afterlife', '--summary'],
      { env: { ...process.env, WRAITH_DATA_DIR: dataDir, WRAITH_CONFIG_DIR: configDir } });
    expect(JSON.parse((await summary()).stdout)).toMatchObject({ valid: true, seq: 0, activity: [] });
    await runtime.engine.ingest(runtime.demoEvents()[0]!);
    const state = await runtime.store.read();
    const result = JSON.parse((await summary()).stdout);
    expect(Object.keys(result).sort()).toEqual(['activity', 'limit', 'seq', 'valid']);
    expect(result).toMatchObject({ valid: true, seq: state.audit.length });
    expect(result.activity.map((row: { type: string }) => row.type)).toContain('event-processed');
    expect(result.activity.reduce((total: number, row: { count: number }) => total + row.count, 0)).toBe(state.audit.length);
    expect(await runtime.store.compareAndSwap(state.revision, {
      ...state, revision: state.revision + 1,
      audit: state.audit.map((entry, i) => i === 0 ? { ...entry, type: 'forged' } : entry),
    })).toBe(true);
    await expect(summary()).rejects.toMatchObject({
      code: 1, stdout: expect.not.stringContaining('"activity"'),
    });
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}, 20_000);

it('saves an independent checkpoint, accepts appends, and detects a valid shorter journal', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'wraith-checkpoint-'));
  try {
    const dataDir = join(workspace, 'journal');
    const configDir = join(workspace, 'config');
    const checkpoint = join(workspace, 'retained.json');
    const runtime = await createRuntime('todo-afterlife', { dataDir, configDir });
    const events = runtime.demoEvents();
    await runtime.engine.ingest(events[0]!);
    const original = await runtime.store.read();
    const cli = (mode: string, app = 'todo-afterlife') => run(process.execPath,
      ['--import', 'tsx', 'scripts/audit.ts', app, mode, checkpoint],
      { env: { ...process.env, WRAITH_DATA_DIR: dataDir, WRAITH_CONFIG_DIR: configDir } });

    const seq = original.audit.length;
    expect((await cli('--save-checkpoint')).stdout).toContain(`Saved checkpoint at sequence ${seq}.`);
    expect(JSON.parse(await readFile(checkpoint, 'utf8'))).toEqual({
      format: 'wraith-audit-checkpoint/1', app: 'todo-afterlife', seq, hash: original.audit.at(-1)!.hash,
    });
    await expect(cli('--save-checkpoint')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('EEXIST') });
    await expect(cli('--check-checkpoint', 'notice-ghoul')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('different app') });

    await runtime.engine.ingest({ ...events[0]!, idempotencyKey: 'appended-after-checkpoint' });
    const updated = await runtime.store.read();
    expect(updated.audit.length).toBeGreaterThan(seq);
    expect((await cli('--check-checkpoint')).stdout).toContain(`current journal has ${updated.audit.length} entries`);
    expect(await runtime.store.compareAndSwap(updated.revision, {
      ...updated, revision: updated.revision + 1, audit: updated.audit.slice(0, seq - 1),
    })).toBe(true);
    expect((await runtime.engine.verifyAudit()).valid).toBe(true);
    await expect(cli('--check-checkpoint')).rejects.toMatchObject({
      code: 1, stdout: expect.stringContaining('Audit does not contain the retained checkpoint'),
    });
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}, 20_000);
