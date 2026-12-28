import { openIde } from './browser.mjs';

const { page, test, inGuest, installExtension, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

await test('the guest starts', guestReady);
await test('Go stops at a breakpoint', async () => {
  await inGuest('mkdir loop; cat > loop/go.mod', 'module loop\n\ngo 1.24\n');
  await inGuest('cat > loop/loop.go', 'package main\n\nimport "fmt"\n\nfunc main() {\n\ttotal := 0\n\tfor i := 1; i <= 3; i++ {\n\t\ttotal += i\n\t}\n\tfmt.Println("total", total)\n}\n');
  await installExtension('golang.go');
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText('loop.go');
  await page.locator('.quick-input-list').getByText('loop.go', { exact: true }).first().click();
  await page.getByRole('tab', { name: 'Go for VS Code' }).waitFor({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'loop.go' }).click();
  await page.locator('.editor-instance .view-line').filter({ hasText: 'Println' }).click();
  await page.keyboard.press('F9');
  await page.keyboard.press('F5');
  await page.getByText('Paused on breakpoint').first().waitFor({ timeout: 180_000 });
});
await finish();
