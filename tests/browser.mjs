import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';

export async function openIde({ screenshots, ignored } = {}) {
  const server = process.env.SITE ? undefined : await preview({ configFile: join(import.meta.dirname, '../web/vite.config.mjs'), preview: { port: 0 } });
  const url = process.env.SITE ?? server.resolvedUrls.local[0].replace('localhost', 'ide.localhost');
  const viewport = { width: 1400, height: 900 };
  const profile = process.env.PROFILES && mkdtempSync(join(process.env.PROFILES, 'profile-'));
  const browser = profile ? undefined : await chromium.launch();
  const context = profile ? await chromium.launchPersistentContext(profile, { viewport }) : await browser.newContext({ viewport });
  let failures = 0;
  const close = async () => {
    await context.close();
    await browser?.close();
    if (profile) rmSync(profile, { recursive: true });
  };

  const openPage = async (address = '') => {
    const page = await context.newPage();
    page.on('pageerror', (error) => console.error('page error:', error.message));
    page.on('console', (message) => message.type() === 'error' && !ignored?.test(message.text()) && console.error('console:', message.text().slice(0, 300)));
    await page.goto(new URL(address, url).href);
    return page;
  };
  const page = await openPage();

  const showNotifications = async () => {
    const button = page.locator('[id="status.notifications"]');
    await button.click({ timeout: 2000 });
    console.log('notifications:', await page.locator('.notification-list-item-message').allTextContents());
    await button.click({ timeout: 2000 });
  };

  const test = async (name, action) => {
    const start = performance.now();
    let error;
    await action().catch((caught) => { error = caught; });
    if (error) failures++;
    console.log(`${error ? 'FAIL' : 'ok  '} ${name} (${((performance.now() - start) / 1000).toFixed(2)} s)`);
    if (error) {
      console.log(error.message);
      if (!page.isClosed()) await showNotifications().catch(() => {});
    }
    if (screenshots && !page.isClosed()) await page.screenshot({ path: join(screenshots, `${name.replace(/\W+/g, '-')}.png`) });
  };

  const guestReady = () => page.waitForFunction(() => window.vm, undefined, { timeout: 60_000 });

  const run = async (command, marker) => {
    await page.locator('.terminal .xterm-screen').first().click();
    await page.keyboard.type(`${command}; echo "[$?]" > /tmp/${marker}\n`);
    let stdout = '';
    for (const start = Date.now(); !stdout && Date.now() - start < 120_000; await page.waitForTimeout(100)) {
      ({ stdout } = await page.evaluate((path) => window.vm.exec('cat', [path]), `/tmp/${marker}`));
    }
    if (stdout !== '[0]\n') throw new Error(`${command}: ${stdout}`);
  };

  const palette = async (command) => {
    const input = page.locator('.quick-input-widget input.input');
    await page.keyboard.press('F1');
    await input.fill(`>${command}`, { timeout: 5000 }).catch(async () => {
      await page.keyboard.press('F1');
      await input.fill(`>${command}`);
    });
    await page.locator('.quick-input-list').getByText(command, { exact: true }).first().click();
  };

  const installExtension = async (id) => {
    const search = page.locator('.extensions-viewlet .monaco-editor').first();
    if (!await search.isVisible()) await page.keyboard.press('Control+Shift+X');
    await search.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(`@id:${id}`);
    const extension = page.locator('.extensions-list .monaco-list-row');
    await page.waitForFunction(() => document.querySelectorAll('.extensions-list .monaco-list-row').length === 1, undefined, { timeout: 20_000 });
    await extension.getByRole('button', { name: /^Install/ }).first().click({ timeout: 20_000 });
    const installed = extension.getByRole('button', { name: /^Manage/ }).first();
    const trust = page.getByRole('button', { name: /^Trust Publisher/ });
    await trust.or(installed).first().waitFor({ timeout: 20_000 });
    if (await trust.isVisible()) await trust.click();
    await installed.waitFor({ timeout: 60_000 });
  };

  const inGuest = (command, input) => page.evaluate(([command, input]) => window.vm.exec('sh', ['-c', `cd /home/user/project && ${command}`], { input }), [command, input]);

  const until = async (check, timeout = 20_000) => {
    for (const start = Date.now(); !await check(); await page.waitForTimeout(100)) {
      if (Date.now() - start > timeout) throw new Error(`never happened: ${check}`);
    }
  };
  const untilFile = (path, content, limit) => until(async () => (await inGuest(`cat ${path}`)).stdout.trim() === content, limit);

  const finish = async () => {
    await close();
    process.exit(failures ? 1 : 0);
  };

  const stopServer = () => {
    server.httpServer.close();
    server.httpServer.closeAllConnections();
  };

  return { page, stopServer, openPage, test, run, palette, installExtension, inGuest, until, untilFile, guestReady, finish };
}
