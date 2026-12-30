import { openIde } from './browser.mjs';

const { page, test, until, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const INSTALLED = 240_000;
const code = page.locator('.editor-instance .view-lines');
const problem = (name) => page.getByRole('treeitem', { name }).first();

const TESTED = `const std = @import("std");

pub fn main() void {
    std.debug.print("{d}\\n", .{double(21)});
}

fn double(value: u32) u32 {
    return 2 * value;
}

test "twice as much" {
    try std.testing.expectEqual(42, double(21));
}
`;

await test('the guest starts', guestReady);
await test('Zig is installed with an example', async () => {
  await page.goto(new URL('/?language=Zig', page.url()).href);
  await page.waitForURL('**/?project=*');
  await page.getByRole('tab', { name: 'hello.zig' }).waitFor({ timeout: INSTALLED });
  await guestReady();
});
await test('the native zig runs it', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type(' 2> /tmp/output; readlink /usr/bin/zig >> /tmp/output\n');
  await untilFile('/tmp/output', 'Hello from Zig\n/opt/wasm/zig/zig', INSTALLED);
});
await test('its server shows an error', async () => {
  await code.getByText('Hello from Zig').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('pub fn main() void {\n    const size: u32 = 1\n}\n');
  await page.keyboard.press('Control+Shift+M');
  await problem(/expected ';' after statement/).waitFor({ timeout: 60_000 });
});
await test('it formats, and finds what the library has', async () => {
  await code.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(TESTED.replaceAll(/\n+ */g, ' '));
  await page.keyboard.press('Control+Shift+I');
  await code.getByText('return 2 * value;').waitFor({ timeout: 60_000 });
  await until(async () => {
    await page.mouse.move(0, 0);
    await code.getByText('expectEqual').hover();
    return page.locator('.monaco-hover').getByText(/fn\sexpectEqual/).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  }, 60_000);
});
await test('a test runs from the editor', async () => {
  await page.keyboard.press('Control+s');
  await page.locator('.testing-run-glyph').click();
  await page.locator('.testing-run-glyph.codicon-testing-passed-icon').waitFor({ timeout: INSTALLED });
});
await finish();
