import { auditHash, verifyAudit, type AuditEntry } from '@wraith-kit/skeleton/core';

const sources = ['notes.txt', 'status.txt'] as const;
const demoKey = 'public-wraith-starter-example';
const example = (source: string): AuditEntry => {
  const entry = {
    seq: 1, at: '2026-12-01T00:00:00.000Z', appId: 'local-watcher', type: 'watcher-configured',
    references: [source], data: { policy: 'read-only', demo: true }, prevHash: '',
  };
  return { ...entry, hash: auditHash(entry, demoKey) };
};

function watcher(source: string, first: AuditEntry) {
  return `// Wraith Kit local watcher — Node.js 22+, no dependencies.
// Run: node wraith-watcher.mjs --example, then create ${source} and run without flags.
// Use --watch to poll every two seconds. Only the local journal and its key are written.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';

const SOURCE = ${JSON.stringify(source)};
const EXAMPLE = ${JSON.stringify(first, null, 2)};
const JOURNAL = '.wraith-' + SOURCE + '.ndjson';
const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
  : value !== null && typeof value === 'object'
    ? '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
    : JSON.stringify(value);
const sign = (entry, key) => createHmac('sha256', key).update(canonical(entry)).digest('hex');
function verify(rows, key) {
  let head = '';
  for (const [index, { hash, ...entry }] of rows.entries()) {
    if (entry.seq !== index + 1 || entry.prevHash !== head || hash !== sign(entry, key)) {
      throw new Error('Audit chain verification failed at sequence ' + (index + 1));
    }
    head = hash;
  }
}
function signingKey(rows) {
  if (process.env.WRAITH_SIGNING_KEY) return { key: process.env.WRAITH_SIGNING_KEY };
  const cwd = realpathSync('.');
  const home = realpathSync(homedir());
  const directory = relative(cwd, home);
  if (!directory || (!isAbsolute(directory) && directory !== '..' && !directory.startsWith('..' + sep))) {
    throw new Error('Signing key would be inside the watched directory. Set WRAITH_SIGNING_KEY.');
  }
  const keyId = rows.find(row => row.data?.keyId)?.data.keyId ??
    (rows.length ? createHash('sha256').update(join(cwd, SOURCE)).digest('hex') : randomBytes(32).toString('hex'));
  if (typeof keyId !== 'string' || !/^[a-f0-9]{64}$/.test(keyId)) throw new Error('Invalid journal key ID.');
  const path = join(home, '.wraith-watcher-' + keyId + '.key');
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || (process.platform !== 'win32' && (stat.mode & 0o077))) {
      throw new Error('Signing key must be a private regular file (0600 on POSIX).');
    }
    return { keyId, key: readFileSync(path, 'utf8') };
  }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (rows.length) throw new Error('The signing key for this journal is missing.');
    const key = randomBytes(32).toString('hex');
    writeFileSync(path, key, { mode: 0o600, flag: 'wx' });
    return { keyId, key };
  }
}
function observe() {
  const lock = JOURNAL + '.lock';
  let fd;
  try { fd = openSync(lock, 'wx', 0o600); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    try {
      if (isStaleLock(lock)) {
        unlinkSync(lock);
        console.warn('Reclaimed a stale journal lock.');
        fd = openSync(lock, 'wx', 0o600);
      }
    } catch (reclaimError) {
      if (reclaimError.code !== 'ENOENT' && reclaimError.code !== 'EEXIST') throw reclaimError;
    }
    if (fd === undefined) {
      const message = 'Journal is locked. Retry after the other observation finishes.';
      if (!process.argv.includes('--watch')) throw new Error(message);
      console.warn(message);
      return;
    }
  }
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
    observeLocked();
  }
  finally { closeSync(fd); unlinkSync(lock); }
}
function isStaleLock(path) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const original = fstatSync(fd);
    if (!original.isFile()) throw new Error('The journal lock must be a regular file.');
    let lease;
    try { lease = JSON.parse(readFileSync(fd, 'utf8')); } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    if (Number.isSafeInteger(lease?.pid) && lease.pid > 0 && Number.isFinite(lease.at)) {
      try { process.kill(lease.pid, 0); return false; }
      catch (error) { if (error.code !== 'ESRCH') return false; }
    } else if (Date.now() - original.mtimeMs < 60_000) return false;
    const current = lstatSync(path);
    return original.ino === current.ino && original.dev === current.dev && original.mtimeMs === current.mtimeMs;
  } finally { closeSync(fd); }
}
function observeLocked() {
  let bytes;
  try { bytes = readFileSync(SOURCE); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const observed = bytes && createHash('sha256').update(bytes).digest('hex');
  try {
    if (lstatSync(JOURNAL).isSymbolicLink()) throw new Error('Refusing a journal symlink.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const fd = openSync(JOURNAL, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
  try {
  if (!fstatSync(fd).isFile()) throw new Error('The journal must be a regular file.');
  const rows = readFileSync(fd, 'utf8').trim().split('\\n').filter(Boolean).map(JSON.parse);
  const { key, keyId } = signingKey(rows);
  verify(rows, key);
  const last = rows.at(-1);
  if (last && last.data.sha256 === observed) return;
  const data = bytes ? { policy: 'read-only', sha256: observed, bytes: bytes.length } : { policy: 'read-only', absent: true };
  if (keyId && !rows.some(row => row.data?.keyId)) data.keyId = keyId;
  const entry = {
    seq: rows.length + 1, at: new Date().toISOString(), appId: 'local-watcher', type: bytes ? 'file-observed' : 'file-absent',
    references: [SOURCE], data,
    prevHash: last?.hash ?? '',
  };
  const row = { ...entry, hash: sign(entry, key) };
  appendFileSync(fd, JSON.stringify(row) + '\\n');
  console.log(JSON.stringify(row));
  } finally { closeSync(fd); }
}
if (process.argv.includes('--example')) {
  verify([EXAMPLE], ${JSON.stringify(demoKey)});
  console.log(JSON.stringify(EXAMPLE));
} else {
  try {
    observe();
    if (process.argv.includes('--watch')) setInterval(() => {
      try { observe(); } catch (error) { console.error(error.message); process.exitCode = 1; process.exit(); }
    }, 2000);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
`;
}

export function watcherStarterRoute(url: URL) {
  if (url.pathname !== '/starter' && url.pathname !== '/starter/download') return;
  const wanted = url.searchParams.get('source') ?? sources[0];
  const source = sources.find((name) => name === wanted);
  if (!source) return new Response('Choose a supported local file.', { status: 400 });
  const first = example(source);
  const verified = verifyAudit([first], demoKey).valid;
  if (url.pathname.endsWith('/download')) {
    return new Response(watcher(source, first), {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="wraith-watcher.mjs"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }
  const options = sources.map((name) => `<option${source === name ? ' selected' : ''}>${name}</option>`).join('');
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Wraith Kit · Watcher starter</title><link rel="stylesheet" href="/assets/wraith.css">
<main id="main" class="landing"><section class="hero">
<div class="hero-copy"><p class="eyebrow">Wraith Kit · Starter builder</p>
<h1>Build a read-only watcher.</h1>
<p class="hero-description">Pick a local file. The watcher reads changes and appends a signed record. It never modifies the source or sends its contents anywhere.</p>
<form method="get" action="/starter"><label for="source">Watch this file</label>
<select id="source" name="source">${options}</select>
<button class="button" type="submit">Generate preview</button></form>
<p><a class="button button-primary" href="/starter/download?source=${source}">Download watcher starter</a></p>
<p class="hero-note">Node.js 22+. Try <code>node wraith-watcher.mjs --example</code>, then create <code>${source}</code> next to the script and run it from that directory. Add <code>--watch</code> to keep watching.</p>
<p><a href="/">Back to TODO Afterlife</a></p></div>
<div class="mechanism"><p class="eyebrow">First audit entry · sample</p>
<h2>${verified ? 'Chain verified' : 'Chain invalid'}</h2><dl><dt>Event</dt><dd>${first.type}</dd>
<dt>Observed file</dt><dd>${source}</dd><dt>Policy</dt><dd>Read-only</dd><dt>Seq.</dt><dd>${first.seq}</dd>
<dt>HMAC</dt><dd><code>${first.hash.match(/.{16}/g)!.join('<wbr>')}</code></dd></dl>
<p class="hero-note">The sample uses a public demo key. Actual observations use a private key stored in your home directory, outside the watched folder, or supplied as <code>WRAITH_SIGNING_KEY</code>.</p></div>
</section></main></html>`, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
