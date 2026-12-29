import { openIde } from './browser.mjs';

const { page, test, palette, inGuest, until, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

const chosen = () => page.evaluate(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('My folder', { create: true }); });
const inFolder = (action, path, text) => page.evaluate(async ([action, path, text]) => {
  const names = path.split('/'), name = names.pop();
  let directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('My folder', { create: true });
  for (const parent of names) directory = await directory.getDirectoryHandle(parent, { create: action === 'write' });
  if (action === 'remove') return directory.removeEntry(name, { recursive: true });
  const file = await directory.getFileHandle(name, { create: action === 'write' });
  if (action === 'read') return (await file.getFile()).text();
  const writable = await file.createWritable();
  await writable.write(text);
  return writable.close();
}, [action, path, text]);
const read = (path) => inFolder('read', path).catch(() => undefined);
const inProject = (path) => `/home/user/My-folder/${path}`;
const guest = (command, input) => inGuest(`cd /home/user/My-folder && ${command}`, input);
const isSynced = () => page.locator('.statusbar').getByText('My folder').waitFor({ timeout: 30_000 });

await test('the guest starts', guestReady);
await test('a folder becomes a project', async () => {
  await inFolder('write', 'readme.txt', 'from the computer\n');
  await inFolder('write', 'src/run.sh', '#!/bin/sh\necho ran\n');
  await inFolder('write', 'node_modules/x/index.js', 'skipped');
  await chosen();
  await palette('Project: Open Folder of This Computer...');
  await page.waitForURL(/project=My-folder/, { timeout: 20_000 });
  await guestReady();
  await isSynced();
  await untilFile(inProject('readme.txt'), 'from the computer');
  await until(async () => (await guest('src/run.sh')).stdout === 'ran\n');
  if ((await guest('ls node_modules')).exitCode === 0) throw new Error('the packages were copied');
});
await test('what the project changes is written in the folder', async () => {
  await guest('mkdir -p made/here && echo new > made/here/file && echo changed > readme.txt && rm -r src');
  await until(async () => await read('made/here/file') === 'new\n' && await read('readme.txt') === 'changed\n');
  await until(async () => await read('src/run.sh') === undefined);
});
await test('what the computer changes arrives in the project', async () => {
  await inFolder('write', 'readme.txt', 'edited elsewhere\n');
  await inFolder('write', 'deep/er/file', 'appeared');
  await untilFile(inProject('readme.txt'), 'edited elsewhere');
  await untilFile(inProject('deep/er/file'), 'appeared');
  await inFolder('remove', 'made');
  await until(async () => (await guest('ls made')).exitCode !== 0);
});
await test('changes made while the page was closed are compared', async () => {
  await page.waitForTimeout(1500);
  await page.goto('about:blank');
  await page.goBack();
  await guestReady();
  await isSynced();
  await guest('echo here > only-here');
  await until(async () => await read('only-here') === 'here\n');
  if (await read('readme.txt') !== 'edited elsewhere\n') throw new Error('the folder lost a change');
});
await test('a file changed on both sides is asked about', async () => {
  await Promise.all([inFolder('write', 'readme.txt', 'theirs\n'), guest('echo mine > readme.txt')]);
  await page.getByRole('button', { name: "Keep the Folder's" }).click({ timeout: 20_000 });
  await untilFile(inProject('readme.txt'), 'theirs');
});
await test('an emptied project leaves the folder as it is', async () => {
  await guest('rm -rf ./*');
  await page.getByText('nothing was deleted from the other').first().waitFor({ timeout: 20_000 });
  if (await read('readme.txt') !== 'theirs\n') throw new Error('the folder was emptied');
});
await finish();
