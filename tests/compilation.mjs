import { openIde } from './browser.mjs';

const { page, test, inGuest, run, guestReady, until, untilFile, finish } = await openIde({ screenshots: process.argv[2] });
const CELL = { width: 8, height: 17 };

await test('the guest starts', guestReady);
await test('a program with an extension for Linux runs emulated', async () => {
  await inGuest('cat > words.py', 'import sys\nimport regex\nopen("size", "w").write(f"{sys.maxsize} {len(regex.findall(str(1), str(1121)))}")\n');
  await run('python3 -m venv .venv && .venv/bin/pip install -q regex && .venv/bin/python words.py', 'installed');
  await untilFile('size', `${2n ** 63n - 1n} 3`);
});
await test('the terminal proposes to compile it', async () => {
  const link = { x: 70 * CELL.width, y: 1.5 * CELL.height };
  const screen = page.locator('.terminal .xterm-screen').first();
  await page.keyboard.down('Control');
  await screen.hover({ position: link });
  await page.waitForTimeout(500);
  await screen.click({ position: link, modifiers: ['Control'] });
  await page.keyboard.up('Control');
  await until(async () => (await inGuest('ls .venv/lib/python3.14/site-packages/regex/_regex.wasm32.so')).exitCode === 0, 90_000);
});
await test('it runs natively then', async () => {
  await run('.venv/bin/python words.py', 'native');
  await untilFile('size', `${2 ** 31 - 1} 3`);
});
await finish();
