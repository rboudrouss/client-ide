import { openIde } from './browser.mjs';

const { page, test, inGuest, until, guestReady, finish } = await openIde({ screenshots: process.argv[2], ignored: /404/ });
const shown = () => page.frames().find((frame) => /\/\/(ports\.|[^./]+-ports\.)[^/]+\/(?!ports\.html)/.test(frame.url()));
const shows = (selector, text) => until(async () => (await shown()?.locator(selector).textContent({ timeout: 500 }).catch(() => ''))?.includes(text));

await test('the guest starts', guestReady);
await test('the example of a page is shown beside its source', async () => {
  await page.locator('.welcome').getByRole('button', { name: 'HTML' }).click();
  await shows('h1', 'Hello from HTML');
});
await test('its style and its script work', async () => {
  await shown().getByRole('button').click();
  await shows('button', 'Clicked 1 times');
  const colour = await shown().getByRole('button').evaluate((button) => getComputedStyle(button).backgroundColor);
  if (colour !== 'rgb(0, 120, 212)') throw new Error(colour);
});
await test('it reloads when one of its files changes', async () => {
  await inGuest('sed -i "s/Clicked/Pressed/" script.js index.html');
  await shows('button', 'Pressed 0 times');
  await inGuest('sed -i "s/Hello from/Changed/" index.html');
  await shows('h1', 'Changed HTML');
});
await test('the run button shows another page, of a directory', async () => {
  await inGuest('mkdir -p "a b" && echo "<!doctype html><h1>Second</h1><a href=../index.html>first</a>" > "a b/page.html"');
  await page.getByRole('treeitem', { name: 'a b' }).click();
  await page.getByRole('treeitem', { name: 'page.html' }).click();
  await page.getByRole('tab', { name: 'page.html' }).waitFor();
  await page.keyboard.press('Control+Alt+n');
  await shows('h1', 'Second');
  await shown().getByRole('link').click();
  await shows('h1', 'Changed HTML');
});
await finish();
