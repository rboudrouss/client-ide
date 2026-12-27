import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

const [program, ...args] = process.argv.slice(2);
const work = mkdtempSync(join(tmpdir(), 'node-'));
process.on('exit', () => rmSync(work, { recursive: true }));

const asBrowser = {
  name: 'as-browser',
  setup({ onResolve, onLoad }) {
    onResolve({ filter: /^@jspm\/core\/nodelibs\// }, ({ path }) => ({ path: join(import.meta.dirname, '../../node_modules/@jspm/core/nodelibs/browser', `${path.split('nodelibs/')[1]}.js`) }));
    onResolve({ filter: /\?worker&url$/ }, () => ({ path: 'worker', namespace: 'worker' }));
    onLoad({ filter: /./, namespace: 'worker' }, () => ({ contents: 'export default ""' }));
  },
};
await build({
  entryPoints: { runtime: join(import.meta.dirname, '../../web/src/node/runtime.js'), host: join(import.meta.dirname, 'host.mjs') },
  outdir: work, outExtension: { '.js': '.mjs' }, bundle: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], external: ['node:*'], plugins: [asBrowser], logLevel: 'error',
});
const { port1, port2 } = new MessageChannel();
const host = new Worker(join(work, 'host.mjs'), { workerData: { port: port2 }, transferList: [port2] });
host.unref();
const port = await new Promise((resolve) => { port1.onmessage = ({ data }) => data && resolve(data); });
port1.close();

const nodeProcess = process;
const { createRuntime } = await import(pathToFileURL(join(work, 'runtime.mjs')));
const { loader } = createRuntime({
  port, env: { ...process.env }, cwd: process.cwd(), argv: [program, ...args],
  parent: { send: console.log, exit: (code) => nodeProcess.exit(code), print: (output, bytes) => nodeProcess[output].write(bytes) },
});
loader.runMain(program);
