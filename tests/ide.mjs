import { openIde } from './browser.mjs';

const { page, test, run, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

await test('the workbench opens the project', () => page.getByRole('treeitem', { name: 'hello.c' }).waitFor({ timeout: 60_000 }));
await test('the guest starts', guestReady);
await test('make in the terminal', () => run('make && ./hello | grep "Hello from C"', 'make'));
await test('dune in the terminal', () => run('dune exec ./hello.exe | grep "Hello from OCaml"', 'dune'));
await test('python in the terminal', () => run('python hello.py | grep "Hello from Python"', 'python'));
await test('go in the terminal', () => run('go run hello.go | grep "Hello from Go"', 'go'));
await test('built files appear in the explorer', () => page.getByRole('treeitem', { name: 'hello', exact: true }).waitFor({ timeout: 10_000 }));
await test('an edit reaches the guest', async () => {
  await page.getByRole('treeitem', { name: 'hello.c' }).click();
  await page.locator('.monaco-editor .view-lines').getByText('Hello from C').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('#include <stdio.h>\nint main(void) { return !puts("edited"); }\n');
  await page.keyboard.press('Control+s');
  await run('make && ./hello | grep edited', 'edited');
});

await test('files survive a reload', async () => {
  await page.getByRole('treeitem', { name: 'hello.py' }).click();
  await page.waitForTimeout(1000);
  await page.reload();
  await page.getByRole('tab', { name: 'hello.py' }).waitFor({ timeout: 60_000 });
  await page.getByRole('treeitem', { name: 'hello.ml' }).waitFor({ timeout: 60_000 });
  await guestReady();
  await run('./hello | grep edited', 'reload');
});
await test('OCaml is highlighted', async () => {
  await page.getByRole('treeitem', { name: 'hello.ml' }).click();
  await page.locator('.monaco-editor .view-line span span').filter({ hasText: /^let$/ }).first().waitFor({ timeout: 20_000 });
});
await test('ocamllsp reports an error', async () => {
  await page.locator('.monaco-editor .view-lines').getByText('Hello from OCaml').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('let x : int = true\n');
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /has type bool/ }).waitFor({ timeout: 60_000 });
  await page.keyboard.press('Control+1');
});
await test('ocamllsp completes', async () => {
  await page.keyboard.insertText('let y = List.filt');
  await page.keyboard.press('Control+Space');
  await page.locator('.suggest-widget').getByText('filter_map').first().waitFor({ timeout: 60_000 });
  await page.keyboard.press('Escape');
});

await test('clangd reports an error', async () => {
  await page.getByRole('treeitem', { name: 'hello.c' }).click();
  await page.locator('.monaco-editor .view-lines').getByText('edited').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('#include <stdio.h>\nint main(void) { return missing; }\n');
  await page.locator('.monaco-editor .squiggly-error').first().waitFor({ timeout: 60_000 });
});
await test('clangd completes', async () => {
  await page.keyboard.insertText('void f(void) { fprin');
  await page.keyboard.press('Control+Space');
  await page.locator('.suggest-widget').getByText('fprintf').first().waitFor({ timeout: 60_000 });
});
await test('clangd completes in C++ with the standard library', async () => {
  await page.evaluate((text) => window.vm.exec('sh', ['-c', 'cat > /home/user/project/hello.cpp'], { input: text }), '#include <iostream>\nint main() { std::cou }\n');
  await page.getByRole('treeitem', { name: 'hello.cpp' }).click();
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /did you mean 'cout'/ }).waitFor({ timeout: 60_000 });
  await page.keyboard.press('Control+1');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  for (let i = 0; i < 'int main() { std::cou'.length; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+Space');
  await page.locator('.suggest-widget').getByText('cout').first().waitFor({ timeout: 60_000 });
});

await test('basedpyright checks a call to another file', async () => {
  await inGuest('cat > util.py', 'def double(x: int) -> int:\n    return 2 * x\n');
  await inGuest('cat > main.py', 'from util import double\nprint(double("a"))\n');
  await page.getByRole('treeitem', { name: 'main.py' }).click();
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /cannot be assigned to parameter "x"/ }).waitFor({ timeout: 60_000 });
});
await test('basedpyright follows a change made in the terminal', async () => {
  await inGuest('cat > util.py', 'def double(x: str) -> str:\n    return 2 * x\n');
  await page.getByRole('treeitem', { name: /cannot be assigned to parameter "x"/ }).waitFor({ state: 'detached', timeout: 60_000 });
  await page.keyboard.press('Control+1');
});
await test('basedpyright completes', async () => {
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('double("a").upp');
  await page.keyboard.press('Control+Space');
  await page.locator('.suggest-widget').getByText('upper').first().waitFor({ timeout: 60_000 });
});

await test('gopls reports an error', async () => {
  await inGuest('cat > hello.go', 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println(missing)\n}\n');
  await page.getByRole('treeitem', { name: 'hello.go' }).click();
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /undefined: missing/ }).waitFor({ timeout: 60_000 });
  await page.keyboard.press('Control+1');
});
await test('gopls completes', async () => {
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('var out = fmt.Sprin');
  await page.keyboard.press('Control+Space');
  await page.locator('.suggest-widget').getByText('Sprintln').first().waitFor({ timeout: 60_000 });
});

await test('a new version of the site is announced', async () => {
  await page.route(page.url(), (route) => route.fulfill({ contentType: 'text/html', body: '<script type="module" src="/assets/newer.js"></script>' }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.locator('.notifications-toasts').getByText('A new version').waitFor({ timeout: 10_000 });
});
await finish();
