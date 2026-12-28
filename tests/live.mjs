import { openIde } from './browser.mjs';

const { page, test, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const { origin } = new URL(page.url());
const panel = page.locator('.share');
const until = async (check, wanted) => {
  let value;
  for (const start = Date.now(); Date.now() - start < 15_000; await page.waitForTimeout(100)) {
    value = await check();
    if (value === wanted) return;
  }
  throw new Error(`unexpected: ${String(value).slice(0, 300)}`);
};
const visit = async (link, name) => {
  const context = await page.context().browser().newContext({ viewport: { width: 1200, height: 800 } });
  await context.addInitScript((own) => localStorage.setItem('client-ide.name', own), name);
  const tab = await context.newPage();
  tab.on('pageerror', (error) => console.error(`${name}:`, error.message));
  tab.on('console', (message) => message.type() === 'error' && console.error(`${name}:`, message.text().slice(0, 300)));
  await tab.goto(link);
  return tab;
};
const open = async (tab, file) => {
  await tab.keyboard.press('Control+p');
  await tab.keyboard.insertText(file);
  await tab.locator('.quick-input-list').getByText(file, { exact: true }).first().click({ timeout: 10_000 });
  await tab.locator('.editor-instance .view-line').first().click();
};
const textOf = async (tab) => (await tab.locator('.editor-instance .view-lines').first().innerText()).replaceAll('\u00a0', ' ').split('\n').map((line) => line.trimEnd()).join('\n').trim();
const start = async () => {
  await panel.getByRole('button', { name: 'Start' }).click();
  const link = panel.getByRole('textbox', { name: 'Live link' });
  await link.waitFor({ timeout: 10_000 });
  return link.inputValue();
};
let ada;

await test('the guest starts', guestReady);
await test('a session is started from the panel', async () => {
  await inGuest('echo "from the host" > shared.txt; echo host > /tmp/where');
  await page.getByRole('tab', { name: 'Share' }).click();
  ada = await visit(await start(), 'Ada');
});
await test('a guest sees the project and uses the machine', async () => {
  await ada.getByRole('treeitem', { name: 'shared.txt' }).waitFor({ timeout: 30_000 });
  await ada.waitForFunction(() => window.vm, undefined, { timeout: 30_000 });
  await until(() => ada.evaluate(async () => (await window.vm.exec('cat', ['/tmp/where'])).stdout), 'host\n');
  await ada.locator('.terminal .xterm-screen').first().click();
  await ada.keyboard.type('echo typed by Ada > typed.txt\n');
  await until(async () => (await inGuest('cat typed.txt')).stdout, 'typed by Ada\n');
  await panel.getByText('Ada').waitFor();
});
await test('both type in the same file', async () => {
  await open(page, 'shared.txt');
  await open(ada, 'shared.txt');
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+Home');
  await ada.keyboard.press('Control+End');
  await Promise.all([page.keyboard.type('Hello, ', { delay: 30 }), ada.keyboard.type('and from Ada', { delay: 30 })]);
  const wanted = 'Hello, from the host\nand from Ada';
  await until(() => textOf(page), wanted);
  await until(() => textOf(ada), wanted);
  await until(async () => (await inGuest('cat shared.txt')).stdout, wanted);
});
await test('a server of the host is previewed by the guest', async () => {
  await inGuest('(python3 -m http.server 8123 > /tmp/served 2>&1 &); for i in $(seq 50); do grep -q ":1FBB .* 0A " /proc/net/tcp && break; sleep 0.2; done');
  const { status, text } = await ada.evaluate(async () => {
    const { readable, writable } = await window.vm.connect(8123);
    const writer = writable.getWriter();
    await writer.write(new TextEncoder().encode('GET /typed.txt HTTP/1.0\r\n\r\n'));
    const answer = await new Response(readable).text();
    return { status: answer.split('\r\n')[0], text: answer.split('\r\n\r\n')[1] };
  });
  if (!status.includes('200') || text !== 'typed by Ada\n') throw new Error(status + text);
});
await test('the guest is told when the session ends', async () => {
  if (process.argv[2]) await ada.screenshot({ path: `${process.argv[2]}/ada.png` });
  await panel.getByRole('button', { name: 'End Session' }).click();
  await ada.getByText('The session has ended.').first().waitFor({ timeout: 10_000 });
  await ada.context().close();
});
await test('a reader sees the project and changes nothing', async () => {
  await inGuest('echo secret > /home/user/outside.txt');
  await panel.getByRole('combobox', { name: 'What they can do' }).selectOption('read');
  const reader = await visit(await start(), 'Bob');
  await reader.waitForFunction(() => window.vm, undefined, { timeout: 30_000 });
  await reader.getByRole('treeitem', { name: 'shared.txt' }).waitFor({ timeout: 15_000 });
  await open(reader, 'shared.txt').catch(async (error) => { if (process.argv[2]) await reader.screenshot({ path: `${process.argv[2]}/bob.png` }); throw error; });
  await until(async () => (await textOf(reader)).startsWith('Hello'), true);
  const attempts = await reader.evaluate(async () => {
    const attempt = (promise) => promise.then(() => 'done', ({ code }) => code);
    const { exec, files } = window.vm;
    return Promise.all([exec('id'), files.write('/home/user/project/shared.txt', new Uint8Array(1)), files.remove('/home/user/project/shared.txt'), files.read('/home/user/outside.txt'), files.read('/usr/../home/user/outside.txt'), files.read('/home/user/project/../outside.txt')].map(attempt));
  });
  if (attempts.join() !== 'EPERM,EPERM,EPERM,ENOENT,ENOENT,ENOENT') throw new Error(attempts.join());
  await page.keyboard.press('Control+End');
  await reader.context().close();
});
await test('a session that is over cannot be joined', async () => {
  await panel.getByRole('button', { name: 'End Session' }).click();
  const late = await visit(`${origin}/#live=${'a'.repeat(22)}.${'A'.repeat(22)}.project`, 'Eve');
  await late.getByText('This session does not exist any more.').waitFor({ timeout: 20_000 });
});
await finish();
