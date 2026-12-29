import { chromium } from 'playwright';
import { openIde } from './browser.mjs';

const { page, test, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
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
    await loading.getByText('client-ide did not start').waitFor({ timeout: 10_000 });
    if (process.argv[2]) await other.screenshot({ path: `${process.argv[2]}/failed.png` });
    await loading.getByRole('button', { name: 'Reload' }).click();
  },
));
await finish();
