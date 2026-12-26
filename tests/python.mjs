import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { vm, run } = await startVm({
  out,
  mounts: { '/mnt/python': join(import.meta.dirname, 'python') },
  packages: ['python3', 'python3-pyc'],
});

let failures = 0;
const report = (name, passed, { ms, exitCode, stdout, stderr }) => {
  if (!passed) failures++;
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name} (${(ms / 1000).toFixed(2)} s)`);
  if (!passed) console.log(`exit ${exitCode}\n${stdout}${stderr}`);
};
const test = async (name, command, expected) => {
  const result = await run(command);
  report(name, result.exitCode === 0 && result.stdout === expected, result);
};

await test('the WASI python comes first', 'command -v python3 && command -v python', '/opt/wasm/bin/python3\n/opt/wasm/bin/python\n');
await test('python starts', 'python3 -c "print(1)"', '1\n');
for (const script of ['modules', 'processes']) {
  const emulated = await run(`/usr/bin/python3 /mnt/python/${script}.py`);
  const wasm = await run(`python3 /mnt/python/${script}.py`);
  report(`${script}.py prints the same as emulated`, wasm.stdout === emulated.stdout && wasm.exitCode === emulated.exitCode && wasm.stdout, wasm);
  if (wasm.stdout !== emulated.stdout) console.log(`emulated: exit ${emulated.exitCode}\n${emulated.stdout}${emulated.stderr}`);
}
await test('zstd', `python3 -c "from compression import zstd; print(zstd.decompress(zstd.compress(b'text' * 1000)) == b'text' * 1000)"`, 'True\n');
await test('too deep a recursion is an exception', 'python3 /mnt/python/recursion.py', '50000\n50000\n');
await test('a virtual environment', 'python3 -m venv --without-pip env && env/bin/python -c "import sys; print(sys.prefix != sys.base_prefix)"', 'True\n');

await vm.stop();
process.exit(failures ? 1 : 0);
