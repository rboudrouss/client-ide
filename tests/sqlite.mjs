import * as files from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MessageChannel, Worker } from 'node:worker_threads';
import { bundle } from './bundle.mjs';

const [out, ...scripts] = process.argv.slice(2);
const { directory, address, remove } = await bundle(out, "export { Bridge } from './bridge.js';\nexport { Buffer } from './buffer.js';\nexport { NodeHost } from './host.js';\nexport { databaseLocks } from './sqlite/host.js';\nexport { createSqlite } from './sqlite/index.js';");
const { databaseLocks, NodeHost } = await import(address);

async function write(path, data, { create = true, truncate = true, offset = 0 }) {
  const file = await files.open(path, (create ? 0o100 : 0) | (truncate ? 0o1000 : 0) | 1);
  await file.write(data, 0, data.length, offset);
  await file.close();
}
async function read(path, offset = 0, size = undefined) {
  const content = await files.readFile(path);
  return new Uint8Array(content.subarray(offset, size === undefined ? undefined : offset + size));
}
const machineFiles = {
  read, write,
  access: files.access, truncate: files.truncate, unlink: files.unlink,
  stat: async (path) => {
    const { size, mtimeMs, ...status } = await files.stat(path);
    return { size, mtimeMs, type: (status.mode & 0o170000) === 0o40000 ? 'dir' : 'file' };
  },
};

let failed = 0;
async function start(script, name = script) {
  const host = new NodeHost(Promise.resolve(), machineFiles);
  const { port1, port2 } = new MessageChannel();
  host.adopt(port1);
  const worker = new Worker(new URL('sqlite-worker.mjs', import.meta.url), { workerData: { address, script, port: port2, directory, name, databaseLocks }, transferList: [port2] });
  worker.on('message', ({ name: about, error }) => {
    console.log(error ? 'FAIL' : 'ok  ', about, error ?? '');
    if (error) failed++;
  });
  worker.on('error', (error) => {
    failed++;
    console.log('FAIL', name, error);
  });
  await new Promise((resolve) => { worker.on('exit', resolve); });
  host.dispose();
}

if (scripts.length) for (const script of scripts) await start(script);
else {
  await start(String(new URL('sqlite/node-sqlite.mjs', import.meta.url)));
  await start(String(new URL('sqlite/files.mjs', import.meta.url)));
  const sharing = String(new URL('sqlite/sharing.mjs', import.meta.url));
  await Promise.all(['first', 'second', 'third'].map((name) => start(sharing, name)));
  const { count } = new DatabaseSync(join(directory, 'shared.db')).prepare('select count from total').get();
  console.log(count === 300 ? 'ok  ' : 'FAIL', `${count} changes were kept`);
  if (count !== 300) failed++;
}
await remove();
if (failed) process.exitCode = 1;
