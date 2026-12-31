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
  console.log(`${isRight ? 'ok  ' : 'FAIL'} ${command.split('\n')[0].slice(0, 110)} (${(ms / 1000).toFixed(2)} s)`);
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
const TREES = `: 'the same tree as Alpine after:' NAME
for apk in apk /sbin/apk; do
  root=/tmp/tree$(echo $apk | tr / -); mkdir -p $root/etc/apk; cp -r /etc/apk/keys $root/etc/apk
  run() { $apk --root $root --no-scripts -X https://dl-cdn.alpinelinux.org/alpine/$release/main -X https://dl-cdn.alpinelinux.org/alpine/$release/community "$@"; }
  release=v3.23; run --initdb add alpine-baselayout sudo shadow perl git tcl lua5.4 > $root.steps 2>&1; echo changed >> $root/etc/profile; touch -d @0 $root/etc/profile
  STEPS
  (cd $root; find . -type f -not -path "./etc/apk/*" -not -path "./lib/apk/*" -not -path "./usr/lib/apk/*" -not -path "./var/*" -exec stat -c '%n %A %h %u %g %Y %s' {} +; find . -not -type f -exec stat -c '%N %A %u %g' {} +
    find . -type f -not -path "./lib/apk/*" -not -path "./usr/lib/apk/*" -not -path "./var/*" -exec md5sum {} +) | sort > $root.list
done; grep -c . /tmp/tree-sbin-apk.list; diff /tmp/treeapk.list /tmp/tree-sbin-apk.list && for steps in /tmp/tree*.steps; do sed -i '/failed to extract/d' $steps; done && diff /tmp/treeapk.steps /tmp/tree-sbin-apk.steps && rm -r /tmp/tree*`;
const sameTrees = (name, steps) => test(TREES.replace('NAME', name).replace('STEPS', () => steps), /^\d{3,}\s*$/);
await sameTrees('an upgrade', 'release=v3.24; run upgrade >> $root.steps 2>&1; run del git tcl >> $root.steps 2>&1');
await sameTrees('a full disk', 'mkdir $root/tmp/small; mount -t tmpfs -o size=2M none $root/usr/share; run add vim >> $root.steps 2>&1; umount $root/usr/share');
await sameTrees('a linked directory', 'mv $root/usr/share $root/usr/shared; ln -s shared $root/usr/share; run add ncurses vim >> $root.steps 2>&1');
await vm.stop();
process.exit(failures ? 1 : 0);
