import { openIde } from './browser.mjs';

const { page, test, palette, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

await test('the guest starts', guestReady);
await test('a language is added from the palette', async () => {
  await palette('Languages: Add a Language...');
  await page.keyboard.insertText('Lua');
  await page.keyboard.press('Enter');
  const trust = page.getByRole('button', { name: /^Trust Publisher/ });
  await trust.click({ timeout: 60_000 });
  await page.getByRole('tab', { name: 'hello.lua' }).waitFor({ timeout: 60_000 });
});
await test('its example is ready to run', async () => {
  await page.waitForTimeout(500);
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type(' > /tmp/lua-output\n');
  await page.waitForFunction(async () => (await window.vm.exec('cat', ['/tmp/lua-output'])).stdout === 'Hello from Lua\n', undefined, { timeout: 20_000 });
});
await test('its language server answers', async () => {
  await page.locator('.monaco-editor .view-lines').getByText('Hello from Lua').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('local x =\n');
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /<exp> expected/ }).waitFor({ timeout: 60_000 });
});
await finish();
