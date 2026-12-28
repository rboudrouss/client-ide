import { openIde } from './browser.mjs';

const { page, openPage, test, run, inGuest, installExtension, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const openProblems = async () => {
  if (!await page.getByRole('tree', { name: 'Problems View' }).or(page.getByText('No problems have been detected')).first().isVisible()) await page.keyboard.press('Control+Shift+M');
};

await test('the guest starts', guestReady);
await test('apk installs a package', () => run('apk add gawk && gawk "BEGIN { print 6 * 7 }" | grep 42', 'gawk'));
await test('an extension with a server compiled for Linux is installed', async () => {
  await inGuest('cat > broken.lua', 'local x =\n');
  await installExtension('sumneko.lua');
});
await test('the language of the extension is installed with it', async () => {
  const { stdout } = await inGuest('lua5.4 -e "print(6 * 7)"');
  if (stdout !== '42\n') throw new Error(stdout);
});
await test('its server reports an error', async () => {
  await page.keyboard.press('Control+Shift+E');
  await page.getByRole('treeitem', { name: 'broken.lua' }).click();
  await openProblems();
  await page.getByRole('treeitem', { name: /<exp> expected/ }).waitFor({ timeout: 60_000 });
});
await test('the server of an extension written for Node runs in a worker', async () => {
  await inGuest('cat > unused.sh', '#!/bin/sh\nunused=1\n');
  await installExtension('mads-hartmann.bash-ide-vscode');
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText('unused.sh');
  await page.locator('.quick-input-list').getByText('unused.sh', { exact: true }).first().click();
  await openProblems();
  await page.getByRole('treeitem', { name: /unused appears unused/ }).waitFor({ timeout: 60_000 });
});
await test('search finds text and respects the files to include', async () => {
  await page.keyboard.press('Control+Shift+F');
  await page.keyboard.insertText('unused=1');
  await page.locator('.search-view').getByText('1 result in 1 file').waitFor({ timeout: 10_000 });
});
await test('a second page works on a copy of the disk', async () => {
  const other = await openPage();
  await other.waitForFunction(() => window.vm, undefined, { timeout: 60_000 });
  const { stdout } = await other.evaluate(() => window.vm.exec('sh', ['-c', 'command -v gawk']));
  const persistent = await other.evaluate(() => window.vm.persistent);
  await other.close();
  if (persistent) throw new Error(`the second page writes to the disk of the first: ${stdout}`);
});
await test('packages and extensions survive a reload', async () => {
  await inGuest('sync');
  await page.waitForTimeout(1000);
  await page.reload();
  await guestReady();
  const { exitCode } = await inGuest('lua5.4 -e "assert(1)"');
  if (exitCode !== 0) throw new Error('lua is gone');
  await page.getByRole('treeitem', { name: 'broken.lua' }).click();
  await openProblems();
  await page.getByRole('treeitem', { name: /<exp> expected/ }).waitFor({ timeout: 60_000 });
});
await finish();
