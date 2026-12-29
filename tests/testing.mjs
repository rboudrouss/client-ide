import { openIde } from './browser.mjs';

const { page, test, until, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const PYTEST = `import pytest


@pytest.mark.parametrize('n', [1, 2])
def test_double(n):
    assert n * 2 == {1: 2, 2: 5}[n]


class TestGroup:
    def test_words(self):
        assert ['a', 'b'] == ['a', 'b']
`;
const UNITTEST = `import unittest


class Sums(unittest.TestCase):
    def test_right(self):
        self.assertEqual(1 + 1, 2)

    def test_wrong(self):
        self.assertEqual(1 + 1, 3)


class MoreSums(Sums):
    pass
`;
const open = async (name) => {
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText(name);
  await page.locator('.quick-input-list').getByText(name, { exact: true }).first().click();
};
const inTree = (name) => page.locator('.test-explorer').getByRole('treeitem', { name }).first();
const expand = async (name) => {
  await until(async () => {
    const state = await inTree(name).getAttribute('aria-expanded', { timeout: 20_000 });
    if (state === 'false') {
      await inTree(name).click();
      await page.keyboard.press('ArrowRight');
    }
    return state === 'true';
  }, 20_000);
};

await test('the guest starts', guestReady);
await test('a project without tests has no view for them', async () => {
  if (await page.locator('.activitybar').getByRole('tab', { name: /^Testing/ }).count()) throw new Error('there is one');
});
await test('the tests of a new file are listed', async () => {
  await inGuest('mkdir -p tests; cat > tests/test_sums.py', UNITTEST);
  await page.locator('.activitybar').getByRole('tab', { name: /^Testing/ }).click({ timeout: 20_000 });
  await inTree(/test_sums\.py/).waitFor();
});
await test('they run with unittest, without anything to install', async () => {
  await palette('Test: Run All Tests');
  await inTree(/test_sums\.py.*Failed/).waitFor({ timeout: 30_000 });
  await expand(/test_sums\.py/);
  await expand(/^Sums/);
  await inTree(/test_right.*Passed/).waitFor();
  await inTree(/test_wrong.*Failed/).waitFor();
  await inTree(/MoreSums.*Failed/).waitFor();
});
await test('those of pytest install it', async () => {
  await inGuest('PATH=/opt/wasm/bin:$PATH python3 -m venv .venv; cat > tests/test_values.py', PYTEST);
  await inTree(/test_values\.py/).waitFor({ timeout: 20_000 });
  await palette('Test: Run All Tests');
  await page.getByRole('button', { name: 'Install and Run' }).click({ timeout: 20_000 });
  await inTree(/test_values\.py.*Failed/).waitFor({ timeout: 90_000 });
  if (await inTree(/site-packages/).count()) throw new Error('the tests of packages are listed');
  await expand(/test_values\.py/);
  await expand(/test_double/);
  await inTree(/\[1\].*Passed/).waitFor();
  await inTree(/\[2\].*Failed/).waitFor();
});
await test('the editor shows them', async () => {
  await open('test_values.py');
  await page.locator('.editor-instance .testing-run-glyph').first().waitFor({ timeout: 20_000 });
  await page.locator('.editor-instance').getByText('4 != 5').waitFor();
});
await finish();
