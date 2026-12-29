import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { vm, run, check } = await startVm({ out, packages: ['git'], mounts: { '/tests': fileURLToPath(new URL('git', import.meta.url)) } });
const emulated = await run('sh /tests/commands.sh /tmp/home 2>&1', { env: { PATH: '/usr/bin:/bin' } });
await check('mv /tmp/home /tmp/emulated && ln -sf /opt/wasm/bin/git /usr/bin/git', { user: 'root' });
const native = await run('sh /tests/commands.sh /tmp/home 2>&1', { env: { PATH: '/usr/bin:/bin' } });
const version = await check('git version --build-options');
await vm.stop();

let failed = false;
const report = (name, ok, details = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n${details}`}`);
  failed ||= !ok;
};
const linesOf = ({ stdout }) => stdout.split('\n');
const difference = linesOf(native).findIndex((line, index) => line !== linesOf(emulated)[index]);
report('git is native', version.stdout.includes('wasm32') || version.stdout.includes('sizeof-long: 4'), version.stdout);
report(`the commands succeed (${linesOf(native).length} lines, ${(native.ms / 1000).toFixed(1)} s, ${(emulated.ms / 1000).toFixed(1)} s emulated)`, native.exitCode === 0 && emulated.exitCode === 0, `${emulated.stdout.slice(-1500)}\n---\n${native.stdout.slice(-1500)}`);
report('they print the same as emulated', native.stdout === emulated.stdout, [emulated, native].map((result) => linesOf(result).slice(Math.max(0, difference - 5), difference + 8).join('\n')).join('\n---\n'));
if (process.env.LOGS) {
  mkdirSync(process.env.LOGS, { recursive: true });
  for (const [name, { stdout }] of Object.entries({ emulated, native })) writeFileSync(`${process.env.LOGS}/${name}.txt`, stdout);
}
process.exit(failed ? 1 : 0);
