import { strictEqual } from 'node:assert';
import { chromium } from 'playwright';
import { openIde } from './browser.mjs';

const { page, test, guestReady, inGuest, until, finish } = await openIde({ screenshots: process.argv[2] });
const elsewhere = async (prepare, check) => {
  const browser = await chromium.launch();
  const other = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  try {
    await prepare(other);
    await other.goto(page.url(), { waitUntil: 'commit' });
    await check(other.locator('#loading'), other);
  } finally {
    await browser.close();
  }
};

await test('the screen of the start leaves', async () => {
  await guestReady();
  await page.locator('#loading').waitFor({ state: 'detached' });
});
await test('it has the colors of the theme', async () => {
  const colorOf = (selector) => page.locator(selector).first().evaluate((element) => getComputedStyle(element).backgroundColor);
  await inGuest('mkdir -p .vscode && cat > .vscode/settings.json', '{ "workbench.colorTheme": "Light Modern" }');
  await until(async () => (await page.evaluate(() => localStorage.getItem('colors'))).includes('#f8f8f8'));
  const title = await colorOf('.part.titlebar');
  await page.route(/\/assets\/main-/, () => {});
  await page.reload({ waitUntil: 'commit' });
  await page.locator('#loading i').first().waitFor({ state: 'attached' });
  strictEqual(await colorOf('#loading i'), title);
  if (process.argv[2]) await page.screenshot({ path: `${process.argv[2]}/light.png` });
  await page.unroute(/\/assets\/main-/);
});
await test('it is there before the editor', () => elsewhere(
  (other) => other.route(/\/assets\/main-/, () => {}),
  (loading) => loading.getByText('The first visit downloads').waitFor({ timeout: 10_000 }),
));
await test('a browser which cannot run the machine is told so', () => elsewhere(
  (other) => other.addInitScript(() => { delete WebAssembly.Suspending; }),
  (loading) => loading.getByText('JSPI').waitFor({ timeout: 10_000 }),
));
await test('a download that fails is reported', () => elsewhere(
  (other) => other.route(/\/assets\/main-/, (route) => route.abort()),
  async (loading, other) => {
    await loading.getByText('client-ide did not start').waitFor({ timeout: 30_000 });
    if (process.argv[2]) await other.screenshot({ path: `${process.argv[2]}/failed.png` });
    await loading.getByRole('button', { name: 'Reload' }).click();
  },
));
await test('and tried again first', () => elsewhere(
  (other) => other.route(/\/assets\/main-/, (route) => route.fulfill({ status: 502 }), { times: 1 }),
  async (loading, other) => {
    await loading.getByText('Trying again').waitFor({ timeout: 10_000 });
    await loading.waitFor({ state: 'detached', timeout: 60_000 });
    strictEqual(await other.locator('.monaco-workbench').count(), 1);
  },
));
await finish();
