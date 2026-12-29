import { basename, dirname, join, relative } from '@jspm/core/nodelibs/path';
import { linesOf } from '../lines.js';
import { projectEnvironment } from '../projects/environment.js';
import { PROJECT } from '../projects/current.js';
import { readProjectFile } from '../projects/files.js';
import { stepsOf } from './path.js';

const TEST = /^func ((?:Test|Fuzz)(?![a-z])\w*)\(\w+ \*testing\.[TF]\)|^func (Example(?![a-z])\w*)\(\)/;
const FRAME = /^=== |^\s*--- (PASS|FAIL|SKIP): /;
const POSITION = /([\w.-]+_test\.go):(\d+)/g;

const files = new Map();
const keyOf = (directory, name) => join(directory, name);
const exactly = (names) => `^(${names.map((name) => name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`;

function testsIn(file, text) {
  const lines = text.split('\n');
  return lines.flatMap((line, index) => {
    const [, test, example] = TEST.exec(line) ?? [];
    const name = test ?? example;
    if (!name) return [];
    const length = lines.slice(index).findIndex((end) => end.startsWith('}'));
    return [{ id: `${file}::${name}`, name, lines: [index + 1, index + 1 + Math.max(0, length)], children: [], isCase: true }];
  });
}

async function moduleAbove(directory) {
  for (let root = directory; ; root = dirname(root)) {
    const text = await readProjectFile(join(root, 'go.mod')).catch(() => undefined);
    if (text !== undefined) return { root, name: /^module\s+"?([^\s"]+)/m.exec(text)?.[1] };
    if (root === '.') return undefined;
  }
}

function lineOf(file, text) {
  const positions = [...text.matchAll(POSITION)].filter(([, name]) => name === basename(file));
  return positions.length ? Number(positions[0][2]) : undefined;
}

async function planOf(tests) {
  const plans = new Map();
  for (const { id } of tests) {
    const [file, test, ...subtests] = id.split('::');
    const directory = dirname(file);
    const names = test ? [test] : [...files].filter(([, from]) => from === file).map(([key]) => basename(key));
    const module = await moduleAbove(directory);
    const key = subtests.length ? id : module?.root;
    const plan = plans.get(key) ?? { module, directories: new Set(), names: new Set(), subtests };
    plan.directories.add(directory);
    names.forEach((name) => plan.names.add(name));
    plans.set(key, plan);
  }
  return [...plans.values()];
}

class Report {
  #module;
  #send;
  #outputs = new Map();

  constructor(module, send) {
    this.#module = module;
    this.#send = send;
  }

  add({ Action: action, Package: name, ImportPath: built, Test: test, Output: output = '', Elapsed: seconds = 0, FailedBuild: failed }) {
    const key = test ? `${name} ${test}` : built;
    if (action === 'output' || action === 'build-output') {
      if (!FRAME.test(output)) this.#outputs.set(key, (this.#outputs.get(key) ?? '') + output);
    } else if (failed) this.#break(name, this.#outputs.get(failed));
    else if (test) this.#answer(action, this.#idOf(name, test), this.#outputs.get(key) ?? '', seconds);
  }

  #directoryOf(name) {
    return join(this.#module.root, relative(`/${this.#module.name}`, `/${name}`));
  }

  #idOf(name, test) {
    const [first] = test.split('/', 1);
    const file = files.get(keyOf(this.#directoryOf(name), first));
    return file && [file, ...test.split('/')].join('::');
  }

  #answer(action, id, text, seconds) {
    if (!id) return;
    if (action === 'run') this.#send({ started: id, isCase: true });
    const outcome = { pass: 'passed', fail: 'failed', skip: 'skipped' }[action];
    if (outcome) this.#send({ ended: id, outcome, seconds, text, line: lineOf(id.split('::', 1)[0], text) });
  }

  #break(name, text) {
    const directory = this.#directoryOf(name);
    for (const file of new Set(files.values())) if (dirname(file) === directory) this.#send({ broken: file, text });
  }
}

export const GO_TESTS = {
  language: 'go',
  files: '**/*_test.go',
  pathOf: stepsOf,

  discover: (vm, changed) => Promise.all(changed.map(async (file) => {
    for (const [key, from] of files) if (from === file) files.delete(key);
    try {
      const tests = testsIn(file, await readProjectFile(file));
      for (const { name } of tests) files.set(keyOf(dirname(file), name), file);
      return { file, tests };
    } catch (error) {
      return { file, error: error.message };
    }
  })),

  async run(vm, tests, { onMessage, onOutput, signal }) {
    for (const { module, directories, names, subtests } of await planOf(tests)) {
      if (signal.aborted) return;
      if (!module) {
        onOutput(`There is no go.mod for ${[...directories].join(', ')}: "go mod init" makes one.\n`);
        continue;
      }
      const pattern = [[...names], ...subtests.map((name) => [name])].map(exactly).join('/');
      const packages = [...directories].map((directory) => `./${relative(module.root, directory)}`);
      const process = await vm.spawn('go', ['test', '-json', '-run', pattern, ...packages], { pty: false, cwd: join(PROJECT, module.root), env: projectEnvironment() });
      const stop = () => process.kill('SIGINT');
      signal.addEventListener('abort', stop);
      const report = new Report(module, onMessage);
      const print = async () => {
        for await (const text of process.stderr.pipeThrough(new TextDecoderStream())) onOutput(text);
      };
      const read = async () => {
        for await (const line of linesOf(process.stdout)) {
          if (!line.startsWith('{')) {
            onOutput(`${line}\n`);
            continue;
          }
          const event = JSON.parse(line);
          if (event.Output) onOutput(event.Output);
          report.add(event);
        }
      };
      await Promise.all([print(), read()]);
      signal.removeEventListener('abort', stop);
    }
  },
};
