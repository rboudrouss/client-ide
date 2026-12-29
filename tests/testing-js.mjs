import { openIde } from './browser.mjs';

const { page, test, until, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const inTree = (name) => page.locator('.test-explorer').getByRole('treeitem', { name }).first();
const expand = async (name) => {
  await until(async () => {
    const state = await inTree(name).getAttribute('aria-expanded', { timeout: 20_000 });
    if (state === 'false') await inTree(name).locator('.monaco-tl-twistie').click();
    return state === 'true';
  }, 20_000);
};
const NODE = `import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';

describe('double', () => {
  it('two words', () => assert.equal(2 * 1, 2));
  it('is wrong', () => {
    assert.deepEqual({ a: 2 * 2 }, { a: 5 });
  });
});
test('a parent', async (t) => {
  await t.test('its child', () => {});
});
`;
const VITEST = `import { describe, expect, test } from 'vitest';

describe('sums', () => {
  test.each([[1, 2], [2, 5]])('%i doubled is %i', (n: number, expected: number) => {
    expect(n * 2).toBe(expected);
  });
  test('right', () => { expect(1 + 1).toBe(2); });
});
`;
const JEST = `const { double } = require('./double');

jest.useFakeTimers();
describe('jest', () => {
  test('double', () => expect(double(2)).toEqual({ value: 4 }));
  test('mocked', () => { const later = jest.fn(); setTimeout(later, 1000); jest.runAllTimers(); expect(later).toHaveBeenCalled(); });
});
`;

await test('the guest starts', guestReady);
await test('the tests of JavaScript are listed', async () => {
  await inGuest('mkdir -p words; echo "{}" > words/package.json; cat > words/double.test.mjs', NODE);
  await inGuest('cat > words/helper.mjs', 'export const test = () => {};\ntest("no", () => {});\n');
  await page.locator('.activitybar').getByRole('tab', { name: /^Testing/ }).click({ timeout: 20_000 });
  await expand(/double\.test\.mjs/);
  await inTree(/^double/).waitFor();
  if (await inTree(/helper/).count()) throw new Error('a file without tests is there');
});
await test('they run with node, without anything to install', async () => {
  await palette('Test: Run All Tests');
  await inTree(/double\.test\.mjs.*Failed/).waitFor({ timeout: 30_000 });
  await expand(/^a parent/);
  await inTree(/its child.*Passed/).waitFor();
  await expand(/^double(?!\.)/);
  await inTree(/two words.*Passed/).waitFor();
  await inTree(/is wrong.*Failed/).waitFor();
});
await test('the difference is in the editor', async () => {
  await inTree(/is wrong/).dblclick();
  await page.locator('.editor-instance').getByText('Expected values to be strictly deep-equal').first().waitFor({ timeout: 20_000 });
});
await test('a single one runs', async () => {
  await inGuest("sed -i 's/a: 5/a: 4/' words/double.test.mjs");
  await inTree(/is wrong/).hover();
  await inTree(/is wrong/).getByRole('button', { name: /^Run Test/ }).click();
  await inTree(/is wrong.*Passed/).waitFor({ timeout: 30_000 });
});
await test('those of vitest install it', async () => {
  await inGuest('mkdir -p sums; echo \'{"devDependencies":{"vitest":"^5"}}\' > sums/package.json; cat > sums/sums.spec.ts', VITEST);
  await expand(/sums\.spec\.ts/);
  await inTree(/sums\.spec\.ts/).hover();
  await inTree(/sums\.spec\.ts/).getByRole('button', { name: /^Run Test/ }).click();
  await page.getByRole('button', { name: 'Install and Run' }).click({ timeout: 20_000 });
  await inTree(/sums\.spec\.ts.*Failed/).waitFor({ timeout: 90_000 });
  await expand(/^sums(?![./])/);
  await inTree(/^right.*Passed/).waitFor();
  await expand(/%i doubled/);
  await inTree(/^1 doubled is 2.*Passed/).waitFor();
  await inTree(/^2 doubled is 5.*Failed/).waitFor();
});
await test('those of jest too', async () => {
  await inGuest('mkdir -p twice; echo \'{"devDependencies":{"jest":"^30"}}\' > twice/package.json; echo "exports.double = (x) => ({ value: x + 1 });" > twice/double.js; cat > twice/twice.test.js', JEST);
  await expand(/twice\.test\.js/);
  await inTree(/twice\.test\.js/).hover();
  await inTree(/twice\.test\.js/).getByRole('button', { name: /^Run Test/ }).click();
  await page.getByRole('button', { name: 'Install and Run' }).click({ timeout: 20_000 });
  await inTree(/twice\.test\.js.*Failed/).waitFor({ timeout: 90_000 });
  await expand(/^jest(?!\.)/);
  await inTree(/^mocked.*Passed/).waitFor();
  await inTree(/^double.*Failed/).waitFor();
});
await finish();
