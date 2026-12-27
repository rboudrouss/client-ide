import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';

const [out] = process.argv.slice(2);
const server = await preview({ configFile: join(import.meta.dirname, '../web/vite.config.mjs'), preview: { port: 0 } });
const sockets = [];
server.httpServer.on('connection', (socket) => sockets.push(socket));
const sent = () => sockets.reduce((total, { bytesWritten }) => total + bytesWritten, 0);

const profile = mkdtempSync(join(out, '../profile-'));
const context = await chromium.launchPersistentContext(profile, { viewport: { width: 1400, height: 900 } });

async function visit() {
  const steps = [];
  const page = await context.newPage();
  const measure = async (name, action) => {
    const before = sent(), start = performance.now();
    await action();
    const seconds = (performance.now() - start) / 1000;
    await page.waitForTimeout(2000);
    steps.push({ name, megabytes: (sent() - before) / 1e6, seconds });
  };
  const run = (command) => measure(command, async () => {
    const { exitCode, stderr } = await page.evaluate(({ command, env }) => window.vm.exec('sh', ['-c', `cd ~/project && ${command}`], { env }), {
      command, env: { PATH: '/opt/wasm/bin:/usr/bin:/bin' },
    });
    if (exitCode !== 0) throw new Error(`${command}: ${stderr}`);
  });
  const open = (file, text, error) => measure(`open ${file}`, async () => {
    await page.evaluate(([path, input]) => window.vm.exec('sh', ['-c', `cat > ~/project/${path}`], { input }), [file, text]);
    await page.getByRole('treeitem', { name: file, exact: true }).click();
    await page.keyboard.press('Control+Shift+M');
    await page.getByRole('treeitem', { name: error }).first().waitFor({ timeout: 120_000 });
  });

  await measure('open the page', async () => {
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.vm, undefined, { timeout: 60_000 });
    await page.getByRole('treeitem', { name: 'README.md' }).waitFor({ timeout: 60_000 });
  });
  await run('make clean 2> /dev/null; rm -f hello; make');
  await open('error.c', 'int main(void) { return missing; }\n', /undeclared identifier/);
  await run('python hello.py');
  await open('error.py', 'print(missing)\n', /"missing" is not defined/);
  await run('rm -rf _build; dune build ./hello.exe');
  await open('hello.ml', 'let x : int = true\n', /has type bool/);
  await run('go run hello.go');
  await open('error.go', 'package main\n\nfunc main() { missing() }\n', /undefined: missing/);
  await page.evaluate(() => window.vm.exec('sh', ['-c', 'cd ~/project && rm -f error.* && echo "let () = print_endline \\"\\"" > hello.ml']));
  await page.waitForTimeout(2000);
  await page.close();
  return steps;
}

const first = await visit(), second = await visit();
console.log('| | First visit | Next visit |\n| --- | --- | --- |');
first.forEach(({ name, megabytes, seconds }, i) => {
  console.log(`| ${name} | ${megabytes.toFixed(1)} MB, ${seconds.toFixed(1)} s | ${second[i].megabytes.toFixed(1)} MB, ${second[i].seconds.toFixed(1)} s |`);
});
const total = (steps) => steps.reduce((sum, { megabytes }) => sum + megabytes, 0).toFixed(0);
console.log(`| Total | ${total(first)} MB | ${total(second)} MB |`);
await context.close();
await server.close();
rmSync(profile, { recursive: true });
process.exit(0);
