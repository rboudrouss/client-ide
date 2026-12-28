import { openIde } from './browser.mjs';

const { page, test, palette, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

const addLanguage = async (name, example) => {
  await palette('Languages: Add a Language...');
  await page.keyboard.insertText(name);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Trust Publisher/ }).click({ timeout: 60_000 });
  await page.getByRole('tab', { name: example }).waitFor({ timeout: 60_000 });
};

await test('the guest starts', guestReady);
await test('a language is added from the palette', async () => {
  await addLanguage('Lua', 'hello.lua');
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
const goals = page.frameLocator('iframe.webview.ready').frameLocator('iframe').getByText('n + 0 = n');
await test('Rocq shows the goals of a proof', async () => {
  await addLanguage('Rocq', 'hello.v');
  await page.locator('.editor-instance .view-line').filter({ hasText: 'intros' }).click();
  await goals.first().waitFor({ timeout: 60_000 });
});
await test('they are still there after a reload', async () => {
  await page.reload();
  await page.locator('.editor-instance .view-line').filter({ hasText: 'intros' }).click();
  await goals.first().waitFor({ timeout: 60_000 });
});
await test('an address adds a language to a new project', async () => {
  await page.goto(new URL('/?language=common%20lisp', page.url()).href);
  await page.waitForURL('**/?project=common-lisp');
  await page.getByRole('tab', { name: 'hello.lisp' }).waitFor({ timeout: 60_000 });
});
await finish();
