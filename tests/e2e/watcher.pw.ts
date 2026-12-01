import { test, expect } from '@playwright/test';
import { createHostedTodo } from '../../scripts/hosted-todo.js';

for (const width of [1280, 390]) {
  test(`generate and download a watcher at ${width}px`, async ({ page }, info) => {
    const render = createHostedTodo('only-for-local-watcher-browser-test', {
      async read() { return undefined; },
      async write() { return false; },
    });
    await page.route('https://wraith.test/**', async (route) => {
      const response = await render(new Request(route.request().url()));
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('https://wraith.test/');
    await page.getByRole('link', { name: 'Build your own watcher starter' }).click();
    await page.getByLabel('Watch this file').selectOption('status.txt');
    await page.getByRole('button', { name: 'Generate preview' }).click();
    await expect(page.getByRole('heading', { name: 'Chain verified' })).toBeVisible();
    await expect(page.getByText('watcher-configured', { exact: true })).toBeVisible();
    await expect(page.getByText('status.txt', { exact: true }).last()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ fullPage: true, path: process.env.FEATURE_SCREENSHOTS
      ? `${process.env.FEATURE_SCREENSHOTS}/wraith-watcher-${width}.png`
      : info.outputPath(`watcher-${width}.png`) });
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download watcher starter' }).click();
    expect((await download).suggestedFilename()).toBe('wraith-watcher.mjs');
  });
}
