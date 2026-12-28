import { openIde } from './browser.mjs';

const { page, test, inGuest, installExtension, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

await test('the guest starts', guestReady);
await test('JavaScript stops at a breakpoint', async () => {
  await inGuest('cat > app.js', 'let total = 0;\nfor (const n of [1, 2, 3]) total += n;\nconsole.log("total", total);\n');
  await installExtension('ms-vscode.js-debug');
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText('app.js');
  await page.locator('.quick-input-list').getByText('app.js', { exact: true }).first().click();
  await page.locator('.editor-instance .view-line').nth(2).click();
  await page.keyboard.press('F9');
  await page.keyboard.press('F5');
  await page.locator('.quick-input-list').getByText('Node.js', { exact: true }).click();
  await page.getByText('Paused on breakpoint').first().waitFor({ timeout: 60_000 });
});
await finish();
