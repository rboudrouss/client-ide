import { createServer } from 'node:http';
import { openIde } from './browser.mjs';

const { page, openPage, test, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const { origin } = new URL(page.url());
const panel = page.locator('.share');
const link = panel.getByRole('textbox', { name: 'Link' });
const until = async (check, wanted) => {
  let value;
  for (const start = Date.now(); Date.now() - start < 15_000; await page.waitForTimeout(200)) {
    value = await check();
    if (wanted(value)) return value;
  }
  throw new Error(`unexpected: ${String(value).slice(0, 300)}`);
};
const contents = (address) => page.evaluate(async (text) => {
  const bytes = Uint8Array.fromBase64(new URL(text).hash.split('=')[1], { alphabet: 'base64url' });
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
}, address);
const shared = () => link.inputValue().then(contents);
const expectFiles = (...wanted) => until(async () => (await shared()).files.map(([path]) => path).sort().join(), (names) => names === wanted.sort().join());
const inTab = (tab, command) => tab.evaluate((text) => window.vm.exec('sh', ['-c', text], { cwd: `/home/user/${new URLSearchParams(window.location.search).get('project')}` }), command);
const open = async (address) => {
  const tab = await openPage(address);
  await tab.waitForURL('**/?project=shared-*');
  await tab.waitForFunction(() => window.vm, undefined, { timeout: 60_000 });
  return tab;
};
let short;

await test('the guest starts', guestReady);
await test('the panel lists the project, without its secrets', async () => {
  await inGuest('rm -rf * .ocamlformat; mkdir src; echo "one" > src/a.txt; echo two > b.txt; echo KEY=1 > .env; printf "\\177ELF" > program; sudo true; apk add tree');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.getByRole('tab', { name: 'Share' }).click();
  await link.waitFor({ timeout: 20_000 });
  await expectFiles('src/a.txt', 'b.txt');
  await panel.locator('summary', { hasText: 'Files' }).press('Enter');
  await panel.getByText('may hold a secret').waitFor();
  await panel.getByRole('checkbox', { name: /^b\.txt/ }).uncheck();
  await expectFiles('src/a.txt');
  await panel.getByRole('checkbox', { name: /^b\.txt/ }).check();
});
await test('a short link is created', async () => {
  await panel.getByRole('textbox', { name: 'Run a command' }).fill('tree > listed.txt');
  await until(shared, ({ run, packages }) => run === 'tree > listed.txt' && packages.includes('tree'));
  await panel.getByRole('button', { name: 'Shorten' }).click();
  short = await until(() => link.inputValue(), (address) => /#shared=/.test(address));
  if (short.length > 80) throw new Error(short);
  await panel.getByRole('button', { name: 'QR Code' }).click();
  await panel.locator('.qr svg').waitFor();
});
await test('it opens the project, and prepares it when the visitor agrees', async () => {
  const tab = await open(short);
  await tab.getByRole('button', { name: /^Trust Folder/ }).click({ timeout: 15_000 });
  await tab.getByText('Command: tree > listed.txt').waitFor({ timeout: 15_000 });
  await tab.getByRole('button', { name: 'Set Up' }).click();
  await until(async () => (await inTab(tab, 'cat listed.txt')).stdout, (text) => text.includes('a.txt'));
  await tab.close();
});
await test('it is deleted', async () => {
  await panel.getByRole('button', { name: 'Delete' }).click();
  await until(() => link.inputValue(), (address) => /#share=/.test(address));
  const tab = await openPage(short);
  await tab.getByText(/The link could not be opened: This link has expired/).first().waitFor({ timeout: 15_000 });
  await tab.close();
});
await test('a repository is given by reference, with what changed', async () => {
  await inGuest(`rm -rf * .env; git init -q && git remote add origin git@github.com:octocat/Hello-World.git && git fetch -q --depth 1 https://github.com/octocat/Hello-World.git master:refs/remotes/origin/master \
    && git reset -q --hard origin/master && echo changed > new.txt && rm README`);
  const { origin: repository, files } = await until(shared, ({ origin: repository, files }) => repository?.deleted.length && files.length);
  if (repository.url !== 'https://github.com/octocat/Hello-World.git' || files.map(([path]) => path).join() !== 'new.txt') throw new Error(JSON.stringify({ repository, files }));
  await panel.getByRole('textbox', { name: 'Run a command' }).fill('');
  await until(shared, ({ run }) => !run);
  const tab = await open(await link.inputValue());
  await until(async () => (await inTab(tab, 'ls; git log --oneline | wc -l')).stdout, (text) => text === 'new.txt\n1\n');
  await tab.close();
});
await test('it runs in the page of another site', async () => {
  await panel.getByRole('tab', { name: 'Embed' }).click();
  const code = await until(() => link.inputValue(), (text) => text.startsWith('<iframe'));
  const site = createServer((_, response) => response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html>${code}`)).listen(0);
  const tab = await openPage(`http://127.0.0.1:${site.address().port}/`);
  const frame = tab.frameLocator('iframe');
  await frame.getByText('changed').waitFor({ timeout: 20_000 });
  await frame.getByRole('button', { name: 'Run' }).click();
  await frame.getByText('Open in client-ide').waitFor({ timeout: 40_000 });
  const running = tab.frames().find((one) => /embed=run/.test(one.url()));
  await running.waitForFunction(() => window.vm, undefined, { timeout: 40_000 });
  await until(() => running.evaluate(async () => (await window.vm.exec('sh', ['-c', 'cat /home/user/shared-*/new.txt'])).stdout), (text) => text === 'changed\n');
  await tab.waitForTimeout(2000);
  if (process.argv[2]) await tab.screenshot({ path: `${process.argv[2]}/embedded.png` });
  await tab.close();
  site.close();
});
await finish();
