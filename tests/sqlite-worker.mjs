import { workerData } from 'node:worker_threads';

const { address, port, script, databaseLocks } = workerData;
const { Bridge, Buffer, createSqlite } = await import(address);
const activity = { track: (promise) => promise };
globalThis.Buffer = Buffer;
const runtime = { bridge: new Bridge(port, activity), process, databaseLocks, timers: { setTimeout, setImmediate } };
await (await import(script)).default(createSqlite(runtime), runtime);
port.close();
