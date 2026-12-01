import { createTodoApp, todoDemoDiff } from '../apps/todo-afterlife/src/index.js';
import { createNoticeApp, noticeDemoEvents } from '../apps/notice-ghoul/src/index.js';
import { Engine, html, type Action, type App } from '@wraith-kit/skeleton/core';
import { MemoryStore } from '@wraith-kit/skeleton/testing';

const clock = () => new Date('2026-11-21T12:00:00Z');

async function run(app: App, source: string, body: string, kind: string) {
  const store = new MemoryStore();
  const engine = new Engine(app, store, { clock, auditKey: 'public-fictional-replay' });
  await engine.accept(source, { body, headers: {}, path: '/approval-replay' });
  const snapshot = await engine.snapshot();
  const [reject, approve] = Object.values(snapshot.actions).filter(action => action.kind === kind && action.status === 'proposed');
  if (!reject || !approve) throw new Error('The replay requires two pending proposals.');
  await engine.decide(reject.id, { type: 'reject', reason: 'Do not accept without enough source evidence.' }, 'demo-reviewer');
  await engine.decide(approve.id, { type: 'approve' }, 'demo-reviewer');
  const tick = await engine.tick();
  if (tick.errors.length) throw new Error('The replay did not complete.');
  const completed = await engine.snapshot();
  const audit = (action: Action) => completed.audit.filter(entry => entry.references.includes(action.id));
  return {
    rejected: completed.actions[reject.id], approved: completed.actions[approve.id],
    rejectedAudit: audit(reject), approvedAudit: audit(approve),
    verified: (await engine.verifyAudit()).valid,
  };
}

export async function runApprovalReplay() {
  const [todo, notice] = await Promise.all([
    run(createTodoApp({ liveIssues: false, owner: 'demo-maintainer', repo: 'hollowmere-demo/checkout' }), 'cli', todoDemoDiff, 'rewrite'),
    run(createNoticeApp({ demo: true }), 'fixture', JSON.stringify(noticeDemoEvents(clock())), 'confirm-record'),
  ]);
  return { todo, notice };
}

export async function approvalReplayRoute(request: Request): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname !== '/approval-replay' || request.method !== 'GET') return;
  const results = url.searchParams.get('run') === '1' ? await runApprovalReplay() : undefined;
  const audit = (entries: Awaited<ReturnType<typeof run>>['approvedAudit']) => html`<ol>${entries.map(entry =>
    html`<li><code>#${entry.seq} ${entry.type}</code> · <code>${entry.hash.slice(0, 12)}</code></li>`)}</ol>`;
  const panel = (name: string, result: Awaited<ReturnType<typeof run>>) => html`
    <section class="mechanism" aria-label="${name}">
      <h2>${name}</h2>
      <p><strong>${result.verified ? 'Audit chain verified' : 'Audit chain invalid'}</strong></p>
      <h3>Rejected proposal</h3>
      <p>${result.rejected.status === 'rejected' && result.rejected.result === undefined ? 'Rejected. No change applied.' : result.rejected.status}</p>
      ${audit(result.rejectedAudit)}
      <h3>Approved change</h3>
      <p>${result.approved.status === 'succeeded' ? result.approved.kind === 'rewrite' ? 'Patch generated. No files modified.' : 'Deadline confirmed for the digest.' : result.approved.status}</p>
      <details><summary>View exact approved output</summary><pre>${result.approved.kind === 'rewrite' ? result.approved.payload.patch : JSON.stringify(result.approved.result, null, 2)}</pre></details>
      ${audit(result.approvedAudit)}
    </section>`;
  const page = html`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width"><title>Wraith Kit approval replay</title>
    <link rel="stylesheet" href="/assets/wraith.css"></head><body>
    <main class="landing"><header class="landing-header"><a href="/">Wraith Kit</a></header>
      <p class="eyebrow">No-login demo · fictional fixtures</p>
      <h1>One approval gate, two adapters</h1>
      <p>Replay the same decisions in TODO Afterlife and Notice Ghoul: reject one proposal and approve another. Nothing leaves this demo.</p>
      <form action="/approval-replay" method="get"><button class="button button-primary" name="run" value="1">Run both adapters</button></form>
      ${results ? html`<div class="app-feature">${panel('TODO Afterlife · diff adapter', results.todo)}${panel('Notice Ghoul · notice adapter', results.notice)}</div>` : ''}
    </main></body></html>`;
  return new Response(String(page), { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  } });
}
