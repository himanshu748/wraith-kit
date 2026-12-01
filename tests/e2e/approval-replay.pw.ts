import { test, expect } from '@playwright/test';
import { createHostedTodo } from '../../scripts/hosted-todo.js';

test('no-login approval replay shows both adapters and their audit entries', async ({ page }) => {
  const render = createHostedTodo('local-approval-browser-fixture-only', {
    async read() { throw new Error('Unexpected workspace read'); },
    async write() { throw new Error('Unexpected workspace write'); },
  });
  await page.route('https://wraith.test/**', async route => {
    const response = await render(new Request(route.request().url()));
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.goto('https://wraith.test/');
  await page.getByRole('link', { name: 'Replay approvals across both adapters' }).click();
  await page.getByRole('button', { name: 'Run both adapters' }).click();
  for (const name of ['TODO Afterlife · diff adapter', 'Notice Ghoul · notice adapter']) {
    const adapter = page.getByRole('region', { name });
    await expect(adapter.getByText('Rejected. No change applied.')).toBeVisible();
    await expect(adapter.getByText('Audit chain verified')).toBeVisible();
    await expect(adapter.getByText(/^#\d+ rejected$/)).toBeVisible();
    await expect(adapter.getByText(/^#\d+ succeeded$/)).toBeVisible();
  }
  await expect(page.getByText('Patch generated. No files modified.')).toBeVisible();
  await expect(page.getByText('Deadline confirmed for the digest.')).toBeVisible();
  expect(await page.context().cookies()).toEqual([]);
  if (process.env.FEATURE_SCREENSHOTS) {
    await page.screenshot({ fullPage: true, path: `${process.env.FEATURE_SCREENSHOTS}/wraith-kit-approval-replay.png` });
  }
});
