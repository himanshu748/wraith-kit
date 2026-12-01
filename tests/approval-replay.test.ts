import { expect, test } from 'vitest';
import { createHostedTodo } from '../scripts/hosted-todo.js';
import { runApprovalReplay } from '../scripts/approval-replay.js';

test('both adapters reject without effect and execute only the approved change', async () => {
  const results = await runApprovalReplay();
  for (const result of Object.values(results)) {
    expect(result.verified).toBe(true);
    expect(result.rejected.status).toBe('rejected');
    expect(result.rejected.result).toBeUndefined();
    expect(result.approved.status).toBe('succeeded');
    expect(result.rejectedAudit.map(entry => entry.type)).toContain('rejected');
    expect(result.rejectedAudit.map(entry => entry.type)).not.toContain('executing');
    expect(result.approvedAudit.map(entry => entry.type)).toEqual(expect.arrayContaining(['approved', 'executing', 'succeeded']));
  }
  expect(results.todo.approved.result).toMatchObject({ artifact: { mediaType: 'text/x-diff; charset=utf-8' } });
  expect(results.notice.approved.result).toHaveProperty('value');
});

test('public approval replay renders both audit chains without workspace storage or cookies', async () => {
  const handle = createHostedTodo('local-approval-test-isolated-secret', {
    async read() { throw new Error('Unexpected workspace read'); },
    async write() { throw new Error('Unexpected workspace write'); },
  });
  const response = await handle(new Request('https://demo.test/approval-replay?run=1'));
  expect(response.status).toBe(200);
  expect(response.headers.has('set-cookie')).toBe(false);
  const page = await response.text();
  expect(page).toContain('TODO Afterlife · diff adapter');
  expect(page).toContain('Notice Ghoul · notice adapter');
  expect(page.match(/Audit chain verified/g)).toHaveLength(2);
});
