import { openIde } from './browser.mjs';

const { page, test, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const browser = await page.context().newCDPSession(page);
const { origin } = new URL(page.url());
const allow = async (spare) => {
  const { usage } = await page.evaluate(() => navigator.storage.estimate());
  await browser.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: usage + spare });
};
const notification = (text) => page.locator('.notifications-toasts .notification-list-item').filter({ hasText: text });
const exists = async (path) => (await inGuest(`ls -d ${path}`)).exitCode === 0;

await test('the guest starts', guestReady);
await test('caches are emptied', async () => {
  await inGuest('mkdir -p /home/user/.npm/_cacache && head -c 20000000 /dev/urandom > /home/user/.npm/_cacache/package && sync');
  await palette('Machine: Free Space...');
  await page.locator('.quick-input-list').getByText('Packages of npm').waitFor({ timeout: 10_000 });
  await page.locator('.quick-input-widget').getByRole('button', { name: 'OK' }).click();
  await notification('freed').waitFor({ timeout: 20_000 });
  if (await exists('/home/user/.npm/_cacache/package')) throw new Error('the cache is still there');
});
await test('a project that cannot be saved is reported, then saved', async () => {
  const machine = page.workers().find((worker) => /machine\.worker/.test(worker.url()));
  await machine.evaluate(() => {
    const { transaction } = IDBDatabase.prototype;
    IDBDatabase.prototype.transaction = function (...options) {
      const failing = transaction.apply(this, options);
      if (this.name === 'client-ide') queueMicrotask(() => failing.abort());
      return failing;
    };
    self.saveAgain = () => { IDBDatabase.prototype.transaction = transaction; };
  });
  await inGuest('echo kept > first');
  await notification('not saved').waitFor({ timeout: 10_000 });
  await machine.evaluate(() => self.saveAgain());
  await inGuest('echo kept > small');
  await page.waitForTimeout(2000);
  await page.reload();
  await guestReady();
  if (!await exists('first small')) throw new Error('the files are lost');
});
await test('the machine is reset, not the projects', async () => {
  await inGuest('touch /home/user/outside && sync');
  await palette('Machine: Reset Machine...');
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reset', exact: true }).click()]);
  await guestReady();
  if (await exists('/home/user/outside') || !await exists('small')) throw new Error('not reset');
});
await test('a full disk is reported', async () => {
  await allow(2 ** 20);
  await inGuest('head -c 100000000 /dev/urandom > /home/user/outside; sync');
  await notification('can only be read').waitFor({ timeout: 30_000 });
});
await finish();
