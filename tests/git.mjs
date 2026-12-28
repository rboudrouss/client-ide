import { openIde } from './browser.mjs';

const { page, test, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const changes = page.locator('.scm-view .monaco-list-rows');
const git = async (command) => {
  const { exitCode, stdout, stderr } = await inGuest(`git ${command}`);
  if (exitCode !== 0) throw new Error(stderr);
  return stdout.trim();
};
const palette = async (command) => {
  await page.keyboard.press('F1');
  await page.keyboard.insertText(command);
  await page.locator('.quick-input-list').getByText(command, { exact: true }).first().click();
};

await test('the guest starts', guestReady);
await test('a repository is created from the palette', async () => {
  await git('config --global user.name Test');
  await git('config --global user.email test@example.org');
  await git('config --global init.defaultBranch main');
  await palette('Git: Initialize Repository');
  await page.locator('.quick-input-list').getByText('project').first().click();
  await page.keyboard.press('Control+Shift+G');
  await changes.getByText('hello.ml').waitFor({ timeout: 20_000 });
});
await test('everything is committed from the Source Control view', async () => {
  await palette('Git: Stage All Changes');
  await changes.getByText('Staged Changes').waitFor({ timeout: 20_000 });
  await page.locator('.scm-view .scm-editor .monaco-editor').first().click();
  await page.keyboard.insertText('first commit');
  await page.keyboard.press('Control+Enter');
  await changes.getByText('hello.ml').waitFor({ state: 'detached', timeout: 20_000 });
  if (await git('log --format=%s') !== 'first commit') throw new Error(await git('log --format=%s'));
});
await test('a change made in the terminal opens as a comparison', async () => {
  await inGuest('echo "let added = 1" >> hello.ml');
  await changes.getByText('hello.ml').click({ timeout: 20_000 });
  await page.locator('.monaco-diff-editor').getByText('added').first().waitFor({ timeout: 20_000 });
});
await test('a repository is cloned from GitHub', async () => {
  await git('clone --depth 1 https://github.com/octocat/Hello-World.git /tmp/hello');
  await git('-C /tmp/hello log -1');
});
await finish();
