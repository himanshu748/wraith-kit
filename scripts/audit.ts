import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { appId, createRuntime } from './runtime.js';

const schema = z.strictObject({
  format: z.literal('wraith-audit-checkpoint/1'),
  app: z.enum(['todo-afterlife', 'notice-ghoul']),
  seq: z.number().int().positive(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});

try {
  const [, , app, mode, file, ...extra] = process.argv;
  const id = appId(app);
  if (extra.length || (mode === '--summary' ? file !== undefined
    : mode !== undefined && (!file || !['--save-checkpoint', '--check-checkpoint'].includes(mode)))) {
    throw new Error('Usage: npm run audit -- <app> [--summary | --save-checkpoint <file> | --check-checkpoint <file>]');
  }
  const retained = mode === '--check-checkpoint' ? schema.parse(JSON.parse(await readFile(file!, 'utf8'))) : undefined;
  if (retained && retained.app !== id) throw new Error('Checkpoint belongs to a different app.');
  const { engine } = await createRuntime(id);
  if (mode === undefined || mode === '--summary') {
    const result = mode === '--summary' ? await engine.summarizeAudit() : await engine.verifyAudit();
    console.log(JSON.stringify(result, null, 2));
    if (!result.valid) process.exitCode = 1;
  } else {
    const result = await engine.checkpointAudit(retained);
    if (!result.valid) {
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = 1;
    } else if (mode === '--save-checkpoint') {
      if (!result.head) throw new Error('The journal has no entries to checkpoint.');
      await writeFile(file!, JSON.stringify({ format: 'wraith-audit-checkpoint/1', app: id, ...result.head }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      console.log(`Saved checkpoint at sequence ${result.head.seq}.`);
    } else {
      console.log(`Retained checkpoint at sequence ${retained!.seq} verified; current journal has ${result.seq} entries.`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
