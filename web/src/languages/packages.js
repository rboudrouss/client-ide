import { ENVIRONMENT } from '../environment.js';
import { readable } from '../space.js';

const lastLineOf = (text) => text.trimEnd().split(/[\r\n]+/).at(-1);

async function installedSize(vm, packages) {
  const { stdout } = await vm.exec('apk', ['add', '--simulate', ...packages]);
  return Number(/^OK: ([\d.]+) MiB/m.exec(stdout)?.[1] ?? 0) * 2 ** 20;
}

async function checkSpace(vm, packages) {
  await vm.exec('apk', ['update']);
  const sizes = [await installedSize(vm, packages), await installedSize(vm, [])];
  const needed = sizes[0] - sizes[1];
  const { quota, usage } = await navigator.storage.estimate();
  if (needed > quota - usage) throw new Error(`it needs ${readable(needed)} and the browser leaves ${readable(quota - usage)} to this site`);
}

export async function missingPackages(vm, packages) {
  if (!packages.length) return [];
  const { stdout } = await vm.exec('apk', ['info', '-e', ...packages]);
  const present = new Set(stdout.split('\n'));
  return packages.filter((name) => !present.has(name));
}

export async function installPackages(vm, wanted, progress) {
  const packages = await missingPackages(vm, wanted);
  if (!packages.length) return;
  await checkSpace(vm, packages);
  const { stdout, stderr, ended } = await vm.spawn('sh', ['-c', 'exec apk add --wait 600 "$@" 2>&1', 'sh', ...packages], { pty: false, env: ENVIRONMENT });
  stderr.cancel();
  let output = '';
  await stdout.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({
    write(text) {
      output += text;
      progress.report({ message: lastLineOf(output) });
    },
  }));
  const { code } = await ended;
  if (code !== 0) throw new Error(lastLineOf(output));
}
