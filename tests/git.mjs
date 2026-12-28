import { openIde } from './browser.mjs';

const { page, test, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const changes = page.locator('.scm-view .monaco-list-rows');
const git = async (command) => {
  const { exitCode, stdout, stderr } = await inGuest(`git ${command}`);
  if (exitCode !== 0) throw new Error(stderr);
  return stdout.trim();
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
await test('a push asks for a name and a password', async () => {
  await inGuest('cat > /tmp/server.js; (node /tmp/server.js > /tmp/requests 2>&1 &)', `require('http').createServer(({ headers }, response) => {
    console.log(headers.authorization);
    response.writeHead(401, { 'www-authenticate': 'Basic realm="test"' }).end();
  }).listen(9999);`);
  await git('remote add origin http://localhost:9999/a/b.git');
  await palette('Git: Refresh');
  await page.waitForTimeout(3000);
  await palette('Git: Push');
  await page.getByRole('button', { name: 'OK', exact: true }).click({ timeout: 10_000 });
  for (const [question, answer] of [['Username', 'someone'], ['Password', 'secret']]) {
    await page.locator('.quick-input-widget').getByText(question).first().waitFor({ timeout: 20_000 });
    await page.keyboard.insertText(answer);
    await page.keyboard.press('Enter');
  }
  const expected = `Basic ${btoa('someone:secret')}`;
  await page.waitForFunction(async (text) => (await window.vm.exec('cat', ['/tmp/requests'])).stdout.includes(text), expected, { timeout: 20_000 });
});
await finish();
