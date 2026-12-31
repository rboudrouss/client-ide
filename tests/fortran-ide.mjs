import { openIde } from './browser.mjs';

const { page, test, run, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const INSTALLED = 240_000;
const code = page.locator('.editor-instance .view-lines');

await test('the guest starts', guestReady);
await test('g++ compiles with the standard library', () => run(
  'printf "#include <iostream>\\nint main() { std::cout << \\"C++ \\" << __GNUC__ << std::endl; }\\n" > gnu.cc && g++ -O2 gnu.cc -o gnu && ./gnu | grep "C++ 15" && readlink /usr/bin/g++ | grep /opt/wasm/gcc', 'g++'));
await test('Fortran is installed with an example', async () => {
  await page.goto(new URL('/?language=Fortran', page.url()).href);
  await page.waitForURL('**/?project=*');
  await page.getByRole('tab', { name: 'hello.f90' }).waitFor({ timeout: INSTALLED });
  await guestReady();
});
await test('the native gfortran compiles it', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type(' > /tmp/output; readlink /usr/libexec/gcc/*/*/f951 >> /tmp/output\n');
  await untilFile('/tmp/output', 'Hello from Fortran\n/opt/wasm/gcc/f951', INSTALLED);
});
await test('its errors are shown', async () => {
  await code.getByText('Hello from Fortran').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('program wrong\n  implicit none\n  print *, missing\nend program wrong\n');
  await page.keyboard.press('Control+s');
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /has no IMPLICIT type/ }).first().waitFor({ timeout: 60_000 });
});
await finish();
