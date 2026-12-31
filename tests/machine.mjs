import { openIde } from './browser.mjs';

const { page, openPage, test, palette, inGuest, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const ready = (tab) => tab.waitForFunction(() => window.vm, undefined, { timeout: 30_000 });
const run = async (tab, command) => (await tab.evaluate((text) => window.vm.exec('sh', ['-c', text], { cwd: '/home/user/project' }), command));
const expect = async (command, wanted, tab = page) => {
  let answer;
  for (const start = Date.now(); Date.now() - start < 3000; await tab.waitForTimeout(100)) {
    answer = await run(tab, command);
    if (answer.stdout === wanted) return;
  }
  throw new Error(`${command}: ${JSON.stringify(answer)}`);
};
const type = async (file, text) => {
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText(file);
  await page.locator('.quick-input-list').getByText(file, { exact: true }).first().click();
  await page.locator('.editor-instance .view-lines').first().click();
  await page.keyboard.insertText(text);
  await page.keyboard.press('Control+s');
  await page.locator('.tab.active:not(.dirty)').first().waitFor();
};
let other;

await test('the guest starts', guestReady);
await test('programs read what the editor saves', async () => {
  await inGuest('echo first > read.txt; cat read.txt');
  await type('read.txt', 'a longer text');
  await expect('cat read.txt', 'first\na longer text');
});
await test('programs watching the project see what the editor saves', async () => {
  await inGuest(`echo one > watched.txt
    for node in /usr/lib/client-ide/node /opt/wasm/bin/node; do
      name=$(basename $(dirname $node))
      (timeout 60 $node -e "fs.watch('.', (event, name) => { console.log(name); process.exit(); }); setTimeout(() => fs.writeFileSync('/tmp/ready-$name', 'ready'), 100)" > /tmp/watch-$name 2>&1 &)
    done`);
  await untilFile('/tmp/ready-*', 'readyready');
  await type('watched.txt', 'two');
  await untilFile('/tmp/watch-*', 'watched.txt\nwatched.txt');
});
await test('a second tab shares the machine', async () => {
  await inGuest('echo shared > /tmp/shared; echo shared > shared.txt');
  other = await openPage();
  await ready(other);
  await expect('cat /tmp/shared shared.txt', 'shared\nshared\n', other);
  await run(other, 'echo changed > from-other.txt');
  await page.getByRole('treeitem', { name: 'from-other.txt' }).waitFor({ timeout: 10_000 });
});
await test('a tab with another project shares it too', async () => {
  await other.goto(new URL('/?project=second', page.url()).href);
  await ready(other);
  await run(other, 'echo here > ../second/here.txt');
  await other.getByRole('treeitem', { name: 'here.txt' }).waitFor({ timeout: 10_000 });
  await expect('cat ../second/here.txt', 'here\n');
});
await test('a project open in another tab is not deleted', async () => {
  await palette('Project: Delete Project...');
  await page.locator('.quick-input-list').getByText('second', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('.notifications-toasts').getByText('second is open in another tab').waitFor({ timeout: 10_000 });
});
await test('the other tab goes on when the first is closed', async () => {
  await inGuest('sync');
  await page.waitForTimeout(500);
  await Promise.all([other.waitForEvent('load', { timeout: 20_000 }), page.close()]);
  await ready(other);
  await expect('cat ../second/here.txt', 'here\n', other);
});
await test('a deleted project is empty when it is opened again', async () => {
  await other.evaluate(() => window.vm.deleteProject('project'));
  await other.goto(new URL('/', other.url()).href);
  await ready(other);
  await expect('ls | grep -c txt', '0\n', other);
});
await test('what was just installed is whole after a reload', async () => {
  await run(other, 'apk add tree');
  await other.waitForTimeout(2000);
  await other.reload();
  await ready(other);
  await expect('apk add --quiet jq 2>&1; apk info -e tree jq', 'jq\ntree\n', other);
});
await finish();
