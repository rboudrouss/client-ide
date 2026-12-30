import { openIde } from './browser.mjs';

const { page, test, inGuest, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const INSTALLED = 240_000;
const code = page.locator('.editor-instance .view-lines');
const problem = (name) => page.getByRole('treeitem', { name }).first();

await test('the guest starts', guestReady);
await test('Java is installed with an example', async () => {
  await page.goto(new URL('/?language=Java', page.url()).href);
  await page.waitForURL('**/?project=*');
  await page.getByRole('tab', { name: 'Hello.java' }).waitFor({ timeout: INSTALLED });
  await guestReady();
});
await test('it runs', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type(' > /tmp/output\n');
  await untilFile('/tmp/output', 'Hello from Java', INSTALLED);
});
await test('its server shows an error', async () => {
  await code.getByText('Hello from Java').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('public class Hello {\n    public static void main(String[] args) {\n        int size = "text";\n        System.out.println(size);\n    }\n}\n');
  await page.keyboard.press('Control+Shift+M');
  await problem(/Type mismatch: cannot convert from String to int/).waitFor({ timeout: 600_000 });
});
await finish();
