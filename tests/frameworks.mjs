import { openIde } from './browser.mjs';

const heading = (name) => (frame) => frame.getByRole('heading', { name });
const APPLICATIONS = {
  Express: ['server.js', heading('Messages')],
  FastAPI: ['main.py', (frame) => frame.getByText('Open /docs to try')],
  Flask: ['app.py', heading('Messages')],
  React: ['App.jsx', heading('Hello from React')],
  Slim: ['index.php', heading('Messages')],
  Svelte: ['App.svelte', heading('Hello from Svelte')],
  'Three.js': ['main.js', (frame) => frame.locator('canvas[data-engine^="three"]')],
  Vue: ['App.vue', heading('Hello from Vue')],
};
const names = process.env.FRAMEWORKS?.split(',') ?? Object.keys(APPLICATIONS);
const { page, test, until, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

const terminal = page.locator('.terminal .xterm-screen').first();
const isShown = async (locate) => (await Promise.all(page.frames().slice(1).map((frame) => locate(frame).first().isVisible().catch(() => false)))).includes(true);

await test('the guest starts', guestReady);
await test('the welcome page proposes web applications', async () => {
  await page.locator('.welcome').getByRole('button', { name: 'Express' }).click();
  await page.getByRole('tab', { name: 'server.js' }).waitFor({ timeout: 20_000 });
});
for (const name of names) {
  const [file, content] = APPLICATIONS[name];
  await test(`an application in ${name} starts and is shown`, async () => {
    await page.goto(new URL(`/?language=${name}`, page.url()).href);
    await guestReady();
    await page.getByRole('tab', { name: file }).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await terminal.click();
    await page.keyboard.press('Enter');
    await page.locator('.notifications-toasts').getByRole('button', { name: 'Open Preview' }).click({ timeout: 120_000 });
    await until(() => isShown(content), 60_000);
  });
}
await finish();
