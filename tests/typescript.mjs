import { openIde } from './browser.mjs';

const { page, test, inGuest, palette, installExtension, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const open = async (file) => {
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText(file);
  await page.locator('.quick-input-list').getByText(file, { exact: true }).first().click();
};
const reports = async (problem) => {
  await palette('View: Focus Problems');
  await page.getByRole('treeitem', { name: problem }).first().waitFor({ timeout: 60_000 });
};

await test('the guest starts', guestReady);
await test('types come from the packages of the project', async () => {
  await inGuest('mkdir -p node_modules/greeting; cat > node_modules/greeting/package.json', '{ "name": "greeting", "version": "1.0.0", "types": "index.d.ts" }');
  await inGuest('cat > node_modules/greeting/index.d.ts', 'export declare function greet(name: string): string;\n');
  await inGuest('cat > hello.ts', 'import { greet } from "greeting";\ngreet(42);\n');
  await open('hello.ts');
  await reports(/'number' is not assignable to parameter of type 'string'/);
});
await test('the extension host restarts', async () => {
  await palette('Developer: Restart Extension Host');
  await page.getByRole('treeitem', { name: /'number' is not assignable/ }).first().waitFor({ state: 'detached', timeout: 20_000 });
  await reports(/'number' is not assignable/);
});
await test('an extension changes the one of TypeScript', async () => {
  await inGuest('cat > hello.vue', '<script setup lang="ts">\nconst count: boolean = 3;\n</script>\n<template><p>{{ count }}</p></template>\n');
  await installExtension('Vue.volar');
  await open('hello.vue');
  await palette('Developer: Restart Extension Host');
  await reports(/'number' is not assignable to type 'boolean'/);
});
await test('extensions survive a reset of the machine', async () => {
  await palette('Machine: Reset Machine...');
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reset', exact: true }).click()]);
  await guestReady();
  await open('hello.vue');
  await reports(/'number' is not assignable to type 'boolean'/);
});
await finish();
