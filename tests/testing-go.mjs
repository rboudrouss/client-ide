import { openIde } from './browser.mjs';

const { page, test, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const inTree = (name) => page.locator('.test-explorer').getByRole('treeitem', { name }).first();
const TESTS = `package words

import "testing"

func TestDouble(t *testing.T) {
	for name, n := range map[string]int{"one": 1, "two words": 2} {
		t.Run(name, func(t *testing.T) {
			if Double(n) != 2 {
				t.Errorf("got %d", Double(n))
			}
		})
	}
}

func TestZero(t *testing.T) {
	if Double(0) != 0 {
		t.Fatal("not zero")
	}
}

func Testing() {}
`;

await test('the guest starts', guestReady);
await test('the tests of Go are listed', async () => {
  await inGuest('mkdir -p words/double; cat > words/go.mod', 'module example.com/words\n\ngo 1.24\n');
  await inGuest('cat > words/double/double.go', 'package words\n\nfunc Double(n int) int { return 2 * n }\n');
  await inGuest('cat > words/double/double_test.go', TESTS);
  await page.locator('.activitybar').getByRole('tab', { name: /^Testing/ }).click({ timeout: 20_000 });
  await inTree(/double_test\.go/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/TestZero/).waitFor();
  if (await inTree(/Testing/).count()) throw new Error('a function which is not a test is there');
});
await test('they run, with their subtests', async () => {
  await palette('Test: Run All Tests');
  await inTree(/TestZero.*Passed/).waitFor({ timeout: 90_000 });
  await inTree(/TestDouble.*Failed/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/^one.*Passed/).waitFor();
  await inTree(/two_words.*Failed/).waitFor();
});
await test('a single subtest runs', async () => {
  await inTree(/^one/).hover();
  await inTree(/^one/).getByRole('button', { name: /^Run Test/ }).click();
  await inTree(/two_words.*(Not yet run|Failed)/).waitFor({ timeout: 60_000 });
  await page.locator('.testing-output-tree, .test-output-peek-tree').getByText('one').first().waitFor({ timeout: 60_000 });
});
await test('the message is in the editor', async () => {
  await inTree(/two_words/).dblclick();
  await page.locator('.editor-instance').getByText('got 4').first().waitFor();
});
await test('a file that does not compile breaks its tests', async () => {
  await inGuest('cat > words/double/double.go', 'package words\n\nfunc Double(n int) int { return m }\n');
  await palette('Test: Run All Tests');
  await inTree(/TestZero.*Errored/).waitFor({ timeout: 60_000 });
});
await finish();
