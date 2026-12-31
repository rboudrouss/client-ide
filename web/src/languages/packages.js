import { ENVIRONMENT } from '../environment.js';
import { readable } from '../space.js';

const linesOf = (text) => text.trimEnd().split(/[\r\n]+/);
const lastLineOf = (text) => linesOf(text).at(-1);
const COUNT_OF_ERRORS = /^\d+ errors?;/;
const causeIn = (text) => linesOf(text).findLast((line) => /\b(error|fail\w*|cannot|could not|unable)\b/i.test(line) && !COUNT_OF_ERRORS.test(line))?.trim() ?? lastLineOf(text);

const PLENTY = 4 * 2 ** 30;

async function installedSize(vm, packages) {
  const { stdout } = await vm.exec('apk', ['add', '--simulate', ...packages]);
  return Number(/^OK: ([\d.]+) MiB/m.exec(stdout)?.[1] ?? 0) * 2 ** 20;
}

async function checkSpace(vm, packages) {
  const { quota, usage } = await navigator.storage.estimate();
  if (quota - usage > PLENTY) return;
  const needed = await installedSize(vm, packages) - await installedSize(vm, []);
  if (needed > quota - usage) throw new Error(`it needs ${readable(needed)} and the browser leaves ${readable(quota - usage)} to this site`);
}

export async function missingPackages(vm, packages) {
  if (!packages.length) return [];
  const { stdout } = await vm.exec('apk', ['info', '-e', ...packages]);
  const present = new Set(stdout.split('\n'));
  return packages.filter((name) => !present.has(name));
}

export async function runWithProgress(vm, command, options, progress) {
  const { stdout, stderr, ended } = await vm.spawn('sh', ['-c', 'exec "$@" 2>&1', 'sh', ...command], { pty: false, ...options });
  stderr.cancel();
  let output = '';
  await stdout.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({
    write(text) {
      output += text;
      progress.report({ message: lastLineOf(output) });
    },
  }));
  const { code } = await ended;
  if (code !== 0) throw new Error(causeIn(output));
}

export async function installPackages(vm, wanted, progress) {
  const packages = await missingPackages(vm, wanted);
  if (!packages.length) return;
  await checkSpace(vm, packages);
  await runWithProgress(vm, ['apk', 'add', '--wait', '600', ...packages], { env: ENVIRONMENT }, progress);
}
