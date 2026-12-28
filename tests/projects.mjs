import { readFile } from 'node:fs/promises';
import { openIde } from './browser.mjs';

const { page, test, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const expectFile = async (path, content) => {
  const { stdout } = await inGuest(`cat ${path}`);
  if (!stdout.includes(content)) throw new Error(`${path}: ${stdout}`);
};
const origin = new URL(page.url()).origin;
const answer = async (text) => {
  await page.locator('.quick-input-widget input').first().waitFor();
  await page.keyboard.insertText(text);
  await page.keyboard.press('Enter');
};

await test('a new project is empty and has its own folder', async () => {
  await guestReady();
  await palette('Project: New Project...');
  await answer('other');
  await page.waitForURL('**/?project=other');
  await guestReady();
  const { stdout } = await page.evaluate(() => window.vm.exec('ls', ['-A'], { cwd: '/home/user/other' }));
  if (stdout) throw new Error(stdout);
});
await test('an archive is imported', async () => {
  await page.evaluate(() => window.vm.exec('sh', ['-c', 'mkdir -p /tmp/in/top/sub && cd /tmp/in && echo one > top/a.txt && echo two > top/sub/b.sh && chmod +x top/sub/b.sh && tar -czf /tmp/in.tar.gz top']));
  const archive = await page.evaluate(async () => (await window.vm.exec('base64', ['-w0', '/tmp/in.tar.gz'])).stdout);
  const chooser = page.waitForEvent('filechooser');
  await palette('Project: Import Archive...');
  await (await chooser).setFiles({ name: 'in.tar.gz', mimeType: 'application/gzip', buffer: Buffer.from(archive, 'base64') });
  await page.getByRole('treeitem', { name: 'a.txt' }).waitFor({ timeout: 10_000 });
});
await test('the project is downloaded as an archive', async () => {
  const download = page.waitForEvent('download');
  await palette('Project: Download Project');
  const archive = await readFile(await (await download).path());
  const { stdout, stderr } = await page.evaluate((content) => window.vm.exec('sh', ['-c', 'base64 -d > /tmp/out.zip && unzip -t /tmp/out.zip && unzip -q -o /tmp/out.zip -d /tmp/out && cat /tmp/out/sub/b.sh'], { input: content }), archive.toString('base64'));
  if (!stdout.includes('two')) throw new Error(stdout + stderr);
});
await test('a link carries the project', async () => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await palette('Project: Copy Link to Share');
  await page.getByText('is in the clipboard').first().waitFor({ timeout: 10_000 });
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto('about:blank');
  await page.goto(link);
  await page.waitForURL('**/?project=shared-*');
  await page.getByRole('button', { name: /^Trust Folder/ }).click({ timeout: 30_000 });
  await page.getByRole('treeitem', { name: 'a.txt' }).waitFor({ timeout: 30_000 });
});
await test('an address opens a GitHub repository', async () => {
  await page.goto(`${origin}/?open=octocat/Hello-World`);
  await page.waitForURL('**/?project=Hello-World');
  await page.getByRole('button', { name: /^Trust Folder/ }).click({ timeout: 30_000 });
  await guestReady();
  await page.getByRole('treeitem', { name: 'README' }).waitFor({ timeout: 60_000 });
  await page.locator('.statusbar').getByText('master').waitFor({ timeout: 20_000 });
});
await test('a project is deleted', async () => {
  await palette('Project: Delete Project...');
  await answer('other');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.waitForFunction(async () => !(await indexedDB.databases()).some(({ name }) => name === 'client-ide/other'), undefined, { timeout: 10_000 });
});
await finish();
