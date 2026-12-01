import { build } from 'esbuild';

await build({
  entryPoints: ['scripts/vercel-todo.ts'],
  outfile: process.argv[2] ?? 'scripts/vercel-todo-bundle.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: ['@vercel/blob', 'cheerio'],
});
