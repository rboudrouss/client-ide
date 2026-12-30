import { basename, dirname, join, relative } from '@jspm/core/nodelibs/path';
import { linesOf } from '../lines.js';
import { PROJECT } from '../projects/current.js';
import { projectEnvironment } from '../projects/environment.js';
import { readProjectFile } from '../projects/files.js';
import { installWith } from './install.js';
import { stepsOf } from './path.js';

const TEST_CLASS = /^\s*(?:(?:final|readonly)\s+)*class\s+\w+\s+extends\s+[\w\\]*TestCase\b/m;
const METHOD = /^(\s*)(?:(?:final|public|static)\s+)*function\s+(\w+)\s*\(/;
const MARKED = /#\[(?:[\w\\]*\\)?Test\]|@test\b/;
const MESSAGE = /##teamcity\[(\w+)((?: \w+='(?:\|.|[^|'])*')*)\]/;
const ATTRIBUTE = / (\w+)='((?:\|.|[^|'])*)'/g;
const DATA = / with data set /;

const escaped = (text) => text.replaceAll(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const unescaped = (text) => text.replaceAll(/\|(0x([\da-fA-F]{4})|.)/g, (_, character, code) => (code ? String.fromCharCode(parseInt(code, 16)) : { n: '\n', r: '\r' }[character] ?? character));

function testsIn(file, text) {
  if (!TEST_CLASS.test(text)) return [];
  const lines = text.split('\n');
  let previous = 0;
  return lines.flatMap((line, index) => {
    const [, indentation, name] = METHOD.exec(line) ?? [];
    if (!name) return [];
    const isMarked = MARKED.test(lines.slice(previous, index).join('\n'));
    previous = index + 1;
    if (!name.startsWith('test') && !isMarked) return [];
    const length = lines.slice(index).findIndex((end) => end.startsWith(`${indentation}}`));
    return [{ id: `${file}::${name}`, name, lines: [index + 1, index + 1 + Math.max(0, length)], children: [], isCase: true }];
  });
}

async function rootOf(file) {
  for (let root = dirname(file); ; root = dirname(root)) {
    if (await readProjectFile(join(root, 'composer.json')).catch(() => undefined) !== undefined || root === '.') return root;
  }
}

async function plansFor(tests) {
  const plans = new Map();
  for (const { id } of tests) {
    const [file, method, data] = id.split('::');
    const root = await rootOf(file);
    const key = method ? file : `${root}/`;
    const plan = plans.get(key) ?? { root, files: new Set(), patterns: [] };
    plan.files.add(file);
    if (method) plan.patterns.push(data ? escaped(`${method} ${data}`) : `${escaped(method)}( with data set .*)?`);
    plans.set(key, plan);
  }
  return [...plans.values()];
}

function idOf({ name, locationHint = '' }) {
  const [, path] = /^php_qn:\/\/(.*?)::/.exec(locationHint) ?? [];
  if (!path || !name) return undefined;
  const at = DATA.exec(name)?.index;
  return [relative(PROJECT, path), ...at === undefined ? [name] : [name.slice(0, at), name.slice(at + 1)]].join('::');
}

function lineIn(file, text) {
  const [, line] = new RegExp(`/${escaped(basename(file))}:(\\d+)`).exec(text) ?? [];
  return line && Number(line);
}

class Report {
  #send;
  #test;
  started = new Set();

  constructor(send) {
    this.#send = send;
  }

  add(event, { message = '', details = '', expected, actual, duration, ...attributes }) {
    if (event === 'testStarted') {
      const id = idOf(attributes);
      if (!id) return;
      this.#test = { id, outcome: 'passed' };
      this.started.add(id.split('::', 1)[0]);
      this.#send({ started: id, isCase: true });
    } else if (!this.#test) return;
    else if (event === 'testFailed') {
      const text = `${message}\n${details}`;
      Object.assign(this.#test, { outcome: 'failed', text, message, expected, actual, line: lineIn(this.#test.id.split('::', 1)[0], details) });
    } else if (event === 'testIgnored') this.#test.outcome = 'skipped';
    else if (event === 'testFinished') {
      const { id, ...result } = this.#test;
      this.#test = undefined;
      this.#send({ ended: id, seconds: Number(duration) / 1000, ...result });
    }
  }
}

export const PHP_TESTS = {
  language: 'php',
  files: '**/*Test.php',
  pathOf: stepsOf,
  install: installWith(['composer', 'install', '--no-interaction']),

  discover: (vm, files) => Promise.all(files.map(async (file) => {
    try {
      return { file, tests: testsIn(file, await readProjectFile(file)) };
    } catch (error) {
      return { file, error: error.message };
    }
  })),

  async run(vm, tests, { onMessage, onOutput, signal }) {
    for (const { root, files, patterns } of await plansFor(tests)) {
      if (signal.aborted) return;
      if (await readProjectFile(join(root, 'vendor/bin/phpunit')).catch(() => undefined) === undefined) {
        onMessage({ lacks: root, text: 'PHPUnit is not installed: "composer require --dev phpunit/phpunit" adds it to the project.\n' });
        continue;
      }
      const args = ['--teamcity', ...patterns.length ? ['--filter', `/::(${patterns.join('|')})$/`] : [], ...[...files].map((file) => relative(root, file))];
      const process = await vm.spawn('php85', ['vendor/bin/phpunit', ...args], { pty: false, cwd: join(PROJECT, root), env: projectEnvironment() });
      const stop = () => process.kill('SIGINT');
      signal.addEventListener('abort', stop);
      const report = new Report(onMessage);
      let printed = '';
      const show = (text) => {
        printed += text;
        onOutput(text);
      };
      const print = async () => {
        for await (const text of process.stderr.pipeThrough(new TextDecoderStream())) show(text);
      };
      const read = async () => {
        for await (const line of linesOf(process.stdout)) {
          const [message, event, attributes] = MESSAGE.exec(line) ?? [];
          const rest = message ? line.replace(message, '') : line;
          if (!message || rest) show(`${rest}\n`);
          if (event) report.add(event, Object.fromEntries([...attributes.matchAll(ATTRIBUTE)].map(([, name, value]) => [name, unescaped(value)])));
        }
      };
      await Promise.all([print(), read()]);
      signal.removeEventListener('abort', stop);
      if (!report.started.size && !signal.aborted) for (const file of files) onMessage({ broken: file, text: printed });
    }
  },
};
