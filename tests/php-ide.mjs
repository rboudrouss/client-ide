import { openIde } from './browser.mjs';

const { page, test, inGuest, untilFile, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const INSTALLED = 240_000;
const inTree = (name) => page.locator('.test-explorer').getByRole('treeitem', { name }).first();
const TESTS = `<?php

use PHPUnit\\Framework\\Attributes\\{DataProvider, Test};
use PHPUnit\\Framework\\TestCase;

final class WordsTest extends TestCase
{
    public function testLength(): void
    {
        $this->assertSame(4, strlen('four'));
    }

    #[Test]
    public function upper(): void
    {
        $this->assertSame('ONE', strtolower('One'));
    }

    #[DataProvider('numbers')]
    public function testNumbers(int $number): void
    {
        $this->assertLessThan(3, $number);
    }

    public static function numbers(): array
    {
        return ['a one' => [1], 'a four' => [4]];
    }
}
`;

await test('the guest starts', guestReady);
await test('PHP is installed with an example', async () => {
  await page.goto(new URL('/?language=PHP', page.url()).href);
  await page.waitForURL('**/?project=*');
  await page.getByRole('tab', { name: 'hello.php' }).waitFor({ timeout: INSTALLED });
  await guestReady();
});
await test('the native php runs it', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type(' > /tmp/output; readlink /usr/bin/php85 >> /tmp/output\n');
  await untilFile('/tmp/output', 'Hello from PHP\n/opt/wasm/php/php85', INSTALLED);
});
await test('it stops at a breakpoint without any configuration', async () => {
  await page.locator('.editor-instance .view-line').nth(2).click();
  await page.keyboard.press('F9');
  await page.keyboard.press('F5');
  await page.locator('.editor-instance .debug-top-stack-frame-line').waitFor({ timeout: 60_000 });
  await page.keyboard.press('F5');
  await page.locator('.debug-toolbar').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.keyboard.press('Control+Shift+F9');
});
await test('its server shows an error', async () => {
  await page.locator('.editor-instance .view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('strlenn("a");\n');
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /Undefined function 'strlenn'/ }).first().waitFor({ timeout: 90_000 });
});
await test('its tests are listed', async () => {
  await inGuest('cat > ~/php/composer.json', '{ "require-dev": { "phpunit/phpunit": "^12" } }\n');
  await inGuest('mkdir -p ~/php/tests; cat > ~/php/tests/WordsTest.php', TESTS);
  await page.locator('.activitybar').getByRole('tab', { name: /^Testing/ }).click({ timeout: 20_000 });
  await inTree(/WordsTest\.php/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/upper/).waitFor();
  if (await inTree(/^numbers/).count()) throw new Error('a method which is not a test is there');
});
await test('they run after installing PHPUnit', async () => {
  await palette('Test: Run All Tests');
  await page.locator('.notifications-toasts').getByRole('button', { name: 'Install and Run' }).click({ timeout: 60_000 });
  await inTree(/testLength.*Passed/).waitFor({ timeout: INSTALLED });
  await inTree(/upper.*Failed/).waitFor();
  await inTree(/testNumbers.*Failed/).locator('.monaco-tl-twistie.collapsible').click();
  await inTree(/a one.*Passed/).waitFor();
  await inTree(/a four.*Failed/).waitFor();
});
await test('the difference is in the editor', async () => {
  await inTree(/upper/).dblclick();
  await page.locator('.editor-instance').getByText('Failed asserting that two strings are identical').first().waitFor();
});
await test('a file that does not compile breaks its tests', async () => {
  await inGuest('cat > ~/php/tests/WordsTest.php', TESTS.replace("strlen('four')", "strlen('four'"));
  await palette('Test: Run All Tests');
  await inTree(/testLength.*Errored/).waitFor({ timeout: 60_000 });
});
await finish();
