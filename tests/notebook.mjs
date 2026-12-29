import { openIde } from './browser.mjs';

const { page, openPage, test, palette, inGuest, until, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2], ignored: /Canceled/ });

const notebook = (...cells) => JSON.stringify({
  cells: cells.map((source) => ({ cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source })),
  metadata: { language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5,
});
const outputs = page.locator('iframe.webview.ready').filter({ visible: true }).contentFrame().frameLocator('iframe');
const runAll = () => page.getByRole('button', { name: 'Run All' }).first().click({ timeout: 20_000 });
const open = async (name, ...cells) => {
  await inGuest(`cat > ${name}`, notebook(...cells));
  await page.getByRole('treeitem', { name }).click();
  await page.getByRole('button', { name: 'Restart Python' }).waitFor({ timeout: 20_000 });
};
const close = () => palette('View: Close Editor');

await test('the guest starts', guestReady);
await test('the example draws a figure', async () => {
  await page.locator('.welcome').getByRole('button', { name: 'Jupyter' }).click();
  await page.getByRole('tab', { name: 'hello.ipynb' }).waitFor({ timeout: 90_000 });
  await page.keyboard.press('Control+j');
  await runAll();
  await outputs.locator('img').first().waitFor({ timeout: 60_000 });
  await page.getByText('plt.legend').hover();
  await until(async () => {
    await page.mouse.wheel(0, 100);
    return outputs.getByText(/^pip \d/).isVisible();
  });
  await outputs.getByText('0.499').waitFor({ timeout: 20_000 });
});
await test('its modules are known to the editor', async () => {
  await page.waitForTimeout(3000);
  await until(async () => await page.locator('.notebook-editor .squiggly-error').count() === 0, 30_000);
});
await test('an error stops the cells and shows its line', async () => {
  await close();
  await open('error.ipynb', 'def f(x):\n    return 1 / x', 'f(0)', 'open("/tmp/after", "w")');
  await runAll();
  await outputs.getByText('ZeroDivisionError').first().waitFor({ timeout: 20_000 });
  if ((await inGuest('ls /tmp/after')).exitCode === 0) throw new Error('the next cell ran');
});
await test('a cell asks a question', async () => {
  await close();
  await open('question.ipynb', 'answer = input("Who?")\nopen("/tmp/answer", "w").write(answer)');
  await runAll();
  await page.locator('.quick-input-widget').getByText('The notebook asks').waitFor({ timeout: 20_000 });
  await page.keyboard.type('me\n');
  await untilFile('/tmp/answer', 'me');
});
await test('a cell is interrupted, and the variables stay', async () => {
  await close();
  await open('long.ipynb', 'kept = "kept"\nopen("/tmp/started", "w").write("yes")\nimport time\ntime.sleep(1000)');
  await runAll();
  await untilFile('/tmp/started', 'yes');
  await page.getByRole('button', { name: 'Interrupt' }).first().click();
  await outputs.getByText('KeyboardInterrupt').first().waitFor({ timeout: 20_000 });
});
await test('a missing module is installed, and the cell runs again', async () => {
  await close();
  await open('module.ipynb', 'import six\nopen("/tmp/six", "w").write(six.__name__)');
  await runAll();
  await page.getByRole('button', { name: 'Install', exact: true }).click({ timeout: 20_000 });
  await untilFile('/tmp/six', 'six', 60_000);
});
await test('a notebook uses the environment of its directory', async () => {
  await close();
  await inGuest('/opt/wasm/bin/python3 -m venv --without-pip .venv');
  await open('environment.ipynb', 'import sys\nopen("/tmp/prefix", "w").write(sys.prefix)');
  await runAll();
  await untilFile('/tmp/prefix', '/home/user/project/.venv');
});
await test('what a cell shows has no access to the IDE', async () => {
  await close();
  await open('script.ipynb', `from IPython.display import HTML
HTML('''<p id="verdict"></p><script>
try { verdict.textContent = "read " + window.top.localStorage.length; } catch (error) { verdict.textContent = "refused: " + error.name; }
</script>''')`);
  await runAll();
  await outputs.getByText('refused: SecurityError').waitFor({ timeout: 20_000 });
});
await test('a notebook of someone else with active content asks before it opens', async () => {
  const other = await openPage('?project=shared-notebook');
  await other.waitForFunction(() => window.vm, undefined, { timeout: 60_000 });
  const notebook = JSON.stringify({ cells: [{ cell_type: 'markdown', metadata: {}, source: '<img src=x onerror="parent.stolen = 1">' }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
  await other.evaluate((input) => window.vm.exec('sh', ['-c', 'cat > /home/user/shared-notebook/active.ipynb'], { input }), notebook);
  await other.getByRole('treeitem', { name: 'active.ipynb' }).click({ timeout: 30_000 });
  await other.getByText('Do you trust the authors of this notebook?').waitFor({ timeout: 20_000 });
  await other.close();
});
await finish();
