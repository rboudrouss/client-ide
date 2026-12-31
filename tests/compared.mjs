import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const DIRECTORY = '/tmp/work';
const HOOK = '/mnt/guest/native-programs';
const EMULATED = `for path in $(find /usr -name '*.emulated'); do rm -f "\${path%.emulated}"; mv "$path" "\${path%.emulated}"; done`;

export async function compareWithEmulated({ out, packages, programs, sources, cases, wanted = [], shell = (command) => command, sameOutput = (output) => output, ignored = /^$/, ...options }) {
  const { vm, run, check } = await startVm({ out, mounts: { '/mnt/guest': join(import.meta.dirname, '../guest') }, packages, ...options });

  const runAll = async (kept) => {
    const results = {};
    await check(`rm -rf ${DIRECTORY} && mkdir -p ${DIRECTORY}`);
    for (const [path, content] of Object.entries(sources)) await check(`cd ${DIRECTORY}; mkdir -p "$(dirname ${path})"; cat > ${path}`, { input: content });
    for (const [name, command] of Object.entries(cases)) {
      if (wanted.length && !wanted.some((word) => name.includes(word))) continue;
      const { stdout, stderr, ms: time } = await run(`cd ${DIRECTORY}; export PATH=/usr/bin:/bin; ${shell(command)}`);
      const files = await check(`cd ${DIRECTORY}; mkdir -p ${kept}; find . -type f | sort | tr '\\n' '\\0' | xargs -0 md5sum; cp -r . ${kept}`);
      results[name] = { time, output: sameOutput(stdout + stderr), files: files.stdout.split('\n').filter((line) => !ignored.test(line.slice(34))) };
    }
    return results;
  };

  await check('rm -rf /tmp/kept.emulated /tmp/kept.native');
  await check(`${EMULATED}; for path in ${programs.join(' ')}; do [ -f $path ] && ! [ -L $path ] || exit 1; done`, { user: 'root' });
  const emulated = await runAll('/tmp/kept.emulated');
  await check(`sh ${HOOK} post-commit; for path in ${programs.join(' ')}; do [ -L $path ] || exit 1; done`, { user: 'root' });
  const native = await runAll('/tmp/kept.native');

  let failures = 0;
  for (const name of Object.keys(emulated)) {
    const [before, after] = [emulated[name], native[name]];
    const files = after.files.filter((line) => !before.files.includes(line)).concat(before.files.filter((line) => !after.files.some((other) => other.slice(34) === line.slice(34))));
    const passed = !files.length && before.output === after.output;
    if (!passed) {
      failures++;
      if (files.length) console.log(files.map((line) => line.slice(34)).join(' '));
      if (before.output !== after.output) {
        const [expected, actual] = [before.output.split('\n'), after.output.split('\n')];
        const at = expected.findIndex((line, index) => line !== actual[index]);
        console.log(`expected: ${expected.slice(at, at + 5).join('\n')}\nactual: ${actual.slice(at < 0 ? expected.length - 1 : at).slice(0, 5).join('\n')}`);
      }
    }
    console.log(`${passed ? 'ok  ' : 'FAIL'} ${name} (${(before.time / 1000).toFixed(2)} s -> ${(after.time / 1000).toFixed(2)} s)`);
  }
  await vm.stop();
  return failures;
}
