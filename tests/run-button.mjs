import { openIde } from './browser.mjs';

const { page, test, inGuest, until, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

const openFile = (name) => page.getByRole('treeitem', { name, exact: true }).click();
const runFile = async () => {
  const button = page.locator('.editor-actions').getByRole('button', { name: /^Run File/ });
  await button.waitFor({ timeout: 20_000 });
  await button.click();
};
const write = (name, text) => inGuest(`cat > ${name}`, text);

await test('the guest starts', guestReady);
await test('a file of Python runs', async () => {
  await write('hello.py', 'open("/tmp/ran", "a").write("python\\n")\n');
  await openFile('hello.py');
  await runFile();
  await untilFile('/tmp/ran', 'python');
});
await test('a program that runs is stopped before it runs again', async () => {
  await write('loop.py', 'import os, time\nopen("/tmp/loops", "a").write("x")\ntime.sleep(1000)\n');
  await openFile('loop.py');
  await runFile();
  await untilFile('/tmp/loops', 'x');
  await runFile();
  await untilFile('/tmp/loops', 'xx');
  await until(async () => (await inGuest('ps -o args | grep -c "python loop.p[y]"')).stdout.trim() === '1');
});
await test('the shell of another directory comes back to the project', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.press('Control+c');
  await page.keyboard.type('cd /tmp\n');
  await until(async () => (await inGuest('for p in $(pidof bash); do readlink /proc/$p/cwd; done')).stdout.includes('/tmp\n'));
  await write('hello.c', '#include <stdio.h>\nint main(void) { fclose(fopen("made-by-c", "w")); }\n');
  await openFile('hello.c');
  await runFile();
  await until(async () => (await inGuest('ls made-by-c')).exitCode === 0, 60_000);
});
await test('a missing language is installed first', async () => {
  await write('hello.lua', 'io.open("/tmp/lua", "w"):write("lua")\n');
  await openFile('hello.lua');
  await runFile();
  await untilFile('/tmp/lua', 'lua');
});
await finish();
