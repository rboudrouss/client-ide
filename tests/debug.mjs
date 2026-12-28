import { openIde } from './browser.mjs';

const { page, test, inGuest, installExtension, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const open = async (file) => {
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText(file);
  await page.locator('.quick-input-list').getByText(file, { exact: true }).first().click();
};
const stopAt = async (line) => {
  await page.locator('.editor-instance .view-line').nth(line - 1).click();
  await page.keyboard.press('F9');
  await page.keyboard.press('F5');
};
const expectValue = async (name, value) => {
  await page.getByText('Paused on breakpoint').first().waitFor({ timeout: 60_000 });
  const locals = page.getByRole('treeitem', { name: /Locals/ });
  await locals.click();
  if ((await locals.getAttribute('aria-expanded')) !== 'true') await locals.click();
  await page.getByRole('treeitem', { name: new RegExp(`^${name}, value ${value}`) }).waitFor({ timeout: 10_000 });
};

await test('the guest starts', guestReady);
await test('a task runs and its errors are listed', async () => {
  await inGuest('mkdir -p .vscode; cat > .vscode/tasks.json', JSON.stringify({ version: '2.0.0', tasks: [{ label: 'compile', type: 'shell', command: 'clang -c wrong.c', problemMatcher: '$gcc' }] }));
  await inGuest('cat > wrong.c', 'int main(void) { return missing; }\n');
  await palette('Tasks: Run Task');
  await page.locator('.quick-input-list').getByText('compile', { exact: true }).first().click();
  await page.locator('[id="status.problems"]').getByLabel(/Errors: 1/).waitFor({ timeout: 60_000 });
  await palette('View: Focus Problems');
  await page.getByRole('treeitem', { name: /undeclared identifier 'missing'/ }).first().waitFor({ timeout: 10_000 });
});
await test('a C program stops at a breakpoint without any configuration', async () => {
  await inGuest('cat > twice.c', '#include <stdio.h>\n\nint main(void) {\n  int n;\n  scanf("%d", &n);\n  n *= 2;\n  printf("twice: %d\\n", n);\n}\n');
  await open('twice.c');
  await stopAt(7);
  await page.locator('.debug-toolbar').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.locator('.terminal-wrapper.active .xterm-screen').click();
  await page.keyboard.type('21\n');
  await expectValue('n', '42');
});
await test('it reads and writes in a terminal', async () => {
  await page.keyboard.press('F5');
  await page.locator('.debug-toolbar').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.keyboard.press('Control+Shift+F9');
});
await test('Python stops at a breakpoint', async () => {
  await inGuest('cat > .vscode/launch.json', JSON.stringify({ version: '0.2.0', configurations: [{ name: 'This file', type: 'debugpy', request: 'launch', program: '${file}', console: 'integratedTerminal' }] }));
  await inGuest('cat > paused.py', 'answer = 6 * 7\nprint("the answer is", answer)\n');
  await installExtension('ms-python.python');
  await open('paused.py');
  await stopAt(2);
  await expectValue('answer', '42');
});
await test('it continues to the end', async () => {
  await page.keyboard.press('F5');
  await page.locator('.debug-toolbar').waitFor({ state: 'hidden', timeout: 30_000 });
});
await finish();
