import { createHttpNetwork } from '../web/src/network/backend.js';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { backend, certificate } = await createHttpNetwork(({ method, url }) => fetch(url, { method }), { log: (error) => console.log('tls:', error.message) });
const { vm, run } = await startVm({ out, net: backend, certificate });
const PATH = '/opt/wasm/programs:/usr/sbin:/usr/bin:/sbin:/bin';

let failures = 0;
const test = async (command, expected = '', options = { user: 'root', env: { PATH } }) => {
  const { stdout, stderr, exitCode, ms } = await run(command, options);
  const isRight = exitCode === 0 && (expected instanceof RegExp ? expected.test(stdout) : stdout.trim() === expected);
  if (!isRight) failures++;
  console.log(`${isRight ? 'ok  ' : 'FAIL'} ${command.slice(0, 110)} (${(ms / 1000).toFixed(2)} s)`);
  if (!isRight) console.log(exitCode, stdout.slice(-800), stderr.slice(-1500));
};
const same = (command) => test(`${command} > /tmp/native 2>&1; /sbin/${command} > /tmp/emulated 2>&1; diff /tmp/native /tmp/emulated`);

await test('apk --version', /^apk-tools 3/);
await test('apk update', /OK: \d+ distinct packages available/);
for (const command of ['apk info', 'apk list --installed', 'apk search ripgrep', 'apk info -a musl', 'apk policy busybox', 'apk info -e musl nothing', 'apk add --simulate python3', 'apk version']) await same(command);
await test('apk add tree && tree --version', /OK: .*tree v/s);
await test('apk add postgresql18 && id postgres', /uid=\d+\(postgres\)/);
await test('/sbin/apk audit --system --full | grep -v "^[ADeU] "; true');
await test('apk del postgresql18 && ! /sbin/apk info -e postgresql18', /OK: /);
await test('apk add nothing-of-the-sort 2>&1 || true', /unable to select packages/);
await test('apk add git && git --version', /git version/);
await test('mkdir -p /tmp/root/etc/apk && cp -r /etc/apk/keys /etc/apk/repositories /tmp/root/etc/apk && apk --root /tmp/root --initdb add alpine-baselayout-data && ls /tmp/root/etc/passwd', /passwd/);
await vm.stop();
process.exit(failures ? 1 : 0);
