import { openIde } from './browser.mjs';

const { page, stopServer, test, run, guestReady, finish } = await openIde({ screenshots: process.argv[2], ignored: /ERR_|\[(gl|host)\]/ });

await test('the page has been used once', async () => {
  await guestReady();
  await run('python hello.py && make', 'first');
  await page.getByRole('treeitem', { name: 'hello.c', exact: true }).click();
  await page.locator('.view-line').getByText('main').first().waitFor();
  await page.waitForTimeout(5000);
  await page.reload();
  await guestReady();
  await page.waitForTimeout(3000);
});
await test('it starts again without its server', async () => {
  stopServer();
  await page.reload();
  await guestReady();
});
await test('programs run', () => run('python hello.py && make -B && ./hello', 'second'));
await test('extensions run', async () => {
  await page.keyboard.press('F1');
  await page.locator('.quick-input-widget input.input').fill('>Git: Initialize Repository');
  await page.locator('.quick-input-list').getByText('Git: Initialize Repository', { exact: true }).click();
  await page.locator('.quick-input-list').getByText('/home/user/project').first().click({ timeout: 20_000 });
  await page.locator('.statusbar-item', { hasText: /main|master/ }).waitFor({ timeout: 30_000 });
});
await finish();
