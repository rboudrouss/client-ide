import * as vscode from 'vscode';
import { basename, dirname, extname, join, relative } from '@jspm/core/nodelibs/path';
import { runWithProgress } from '../languages/packages.js';
import { linesOf } from '../lines.js';
import { PROJECT } from '../projects/current.js';
import { projectEnvironment } from '../projects/environment.js';
import { readProjectFile } from '../projects/files.js';
import { stepsOf } from './path.js';
import JEST_REPORTER from './reporters/jest.cjs?raw';
import MOCHA_REPORTER from './reporters/mocha.cjs?raw';
import NODE_REPORTER from './reporters/node.mjs?raw';
import VITEST_REPORTER from './reporters/vitest.mjs?raw';

const EXTENSIONS = ['js', 'cjs', 'mjs', 'jsx', 'ts', 'cts', 'mts', 'tsx'];
const NAMES = ['*.test', '*.spec', '*-test', '*_test', 'test-*', 'test', 'tests/**/*', 'test/**/*', '__tests__/**/*'];
const REPORTERS = '/tmp/client-ide/reporters';
const MARK = '\u001e';
const escaped = (text) => text.replaceAll(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const RUNNERS = {
  node: {
    imported: /\bfrom\s*['"]node:test['"]|\brequire\(\s*['"]node:test['"]\s*\)|\bimport\s*['"]node:test['"]/,
    reporter: ['node.mjs', NODE_REPORTER],
    command: ({ reporter, pattern, files }) => ['--test', `--test-reporter=${reporter}`, ...pattern ? [`--test-name-pattern=${pattern}`] : [], ...files],
  },
  vitest: {
    imported: /['"]vitest['"]/,
    program: 'vitest/vitest.mjs',
    reporter: ['vitest.mjs', VITEST_REPORTER],
    command: ({ reporter, pattern, files }) => ['run', `--reporter=${reporter}`, '--includeTaskLocation', ...pattern ? ['-t', pattern] : [], ...files],
  },
  jest: {
    imported: /['"]@jest\/globals['"]/,
    program: 'jest/bin/jest.js',
    reporter: ['jest.cjs', JEST_REPORTER],
    command: ({ reporter, pattern, files }) => [`--reporters=${reporter}`, '--testLocationInResults', ...pattern ? ['-t', pattern] : [], '--runTestsByPath', ...files],
  },
  mocha: {
    imported: /['"]mocha['"]/,
    program: 'mocha/bin/mocha.js',
    reporter: ['mocha.cjs', MOCHA_REPORTER],
    command: ({ reporter, pattern, files }) => ['--reporter', reporter, ...pattern ? ['--grep', pattern] : [], ...files],
  },
};

const known = new Map();
const asId = (file, names) => [file, ...names.map((name) => name.replaceAll('::', '∷'))].join('::');
const parsed = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

async function packagesAbove(file) {
  const found = [];
  for (let root = dirname(file); ; root = dirname(root)) {
    const description = parsed(await readProjectFile(join(root, 'package.json')).catch(() => ''));
    if (description) found.push({ root, dependencies: { ...description.dependencies, ...description.devDependencies }, usesNode: /\bnode\b.*\s--test\b/.test(description.scripts?.test) });
    if (root === '.') return found;
  }
}

async function runnerOf(file, source) {
  const packages = await packagesAbove(file);
  const [{ root } = { root: '.' }] = packages;
  const imported = Object.keys(RUNNERS).find((name) => RUNNERS[name].imported.test(source));
  if (imported === 'node') return { root, name: imported };
  for (const { root: directory, dependencies, usesNode } of packages) {
    const name = Object.keys(RUNNERS).find((each) => each in dependencies && (!imported || each === imported));
    if (name) return { root: directory, name };
    if (usesNode && !imported) return { root: directory, name: 'node' };
  }
  return imported && { root, name: imported };
}

function identified(file, declared, above = []) {
  return declared.map(({ name, isRepeated, lines, children }) => {
    const names = [...above, name];
    return { id: asId(file, names), name, names, lines, isRepeated, children: identified(file, children, names), isCase: true };
  });
}

const flattened = (tests) => tests.flatMap((test) => [test, ...flattened(test.children)]);
const placeholders = (name) => escaped(name).replaceAll(/%(?:[sdifjo#$]|%)|\\\$\\\{[^}]*\\\}|\\\$[\w\\.]+/g, '.*');

function patternFor(file, id) {
  const { tests } = known.get(file);
  const test = tests.find((each) => each.id === id);
  if (!test) return `^${id.split('::').slice(1).filter((step) => !tests.some(({ name, isRepeated }) => isRepeated && name === step)).map((name) => escaped(name.replaceAll('∷', '::'))).join(' ')}$`;
  const above = test.names.map((_, i) => tests.find(({ names }) => names.length === i + 1 && names.every((name, j) => name === test.names[j])));
  return `^${above.map(({ name, isRepeated }) => (isRepeated ? placeholders(name) : escaped(name))).join(' ')}${test.children.length ? '( |$)' : '$'}`;
}

function plansFor(tests) {
  const plans = new Map();
  for (const { id } of tests) {
    const [file] = id.split('::', 1);
    const { runner } = known.get(file);
    const isWhole = id === file;
    const key = [runner.root, runner.name, isWhole ? '' : file].join('\0');
    const plan = plans.get(key) ?? { runner, files: new Set(), patterns: [] };
    plan.files.add(file);
    if (!isWhole) plan.patterns.push(patternFor(file, id));
    plans.set(key, plan);
  }
  return [...plans.values()];
}

function idFor(file, names, line) {
  const { tests } = known.get(file) ?? { tests: [] };
  const id = asId(file, names);
  if (tests.some((test) => test.id === id)) return id;
  const matches = (test) => test.names.length === names.length && test.names.every((name, i) => name === names[i] || new RegExp(`^${placeholders(name)}$`).test(names[i]));
  const repeated = tests.find((test) => test.isRepeated && test.lines[0] === line && matches(test)) ?? tests.find((test) => test.isRepeated && matches(test));
  return repeated ? `${repeated.id}::${asId('', [names.at(-1)]).slice('::'.length)}` : id;
}

function lineIn(file, text = '') {
  const [, line] = new RegExp(`${escaped(basename(file))}:(\\d+):\\d+`).exec(text) ?? [];
  return line && Number(line);
}

function converted({ file: path, names, line, started, broken, text, ...ended }) {
  const file = relative(PROJECT, path);
  if (broken) return { broken: file, text: text ?? '' };
  const id = idFor(file, names, line);
  return started ? { started: id, isCase: true } : { ended: id, text, line: lineIn(file, text), ...ended };
}

async function writeReporters(vm) {
  const files = Object.values(RUNNERS).flatMap(({ reporter }) => reporter);
  await vm.exec('sh', ['-c', 'mkdir -p "$0" && cd "$0" && while [ $# -gt 0 ]; do printf %s "$2" > "$1"; shift 2; done', REPORTERS, ...files]);
}

export const JAVASCRIPT_TESTS = {
  language: 'javascript',
  languages: ['javascript', 'javascriptreact', 'typescript', 'typescriptreact'],
  files: `{${NAMES.flatMap((name) => EXTENSIONS.map((extension) => `**/${name}.${extension}`)).join(',')}}`,
  pathOf: stepsOf,

  async discover(vm, files) {
    const { testsDeclaredIn } = await import('./declared.js');
    return Promise.all(files.map(async (file) => {
      try {
        const source = await readProjectFile(file);
        const runner = await runnerOf(file, source);
        const extension = extname(file);
        const tests = runner ? identified(file, testsDeclaredIn(source, { isTypeScript: /ts/.test(extension), hasMarkup: !/^\.[cm]?ts$/.test(extension) })) : [];
        known.set(file, { runner, tests: flattened(tests) });
        return { file, tests };
      } catch (error) {
        return { file, error: error.message };
      }
    }));
  },

  async install(vm, lacking) {
    const action = 'Install and Run';
    if (await vscode.window.showInformationMessage('The packages of this project are not installed.', action) !== action) return false;
    for (const root of new Set(lacking)) {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Installing packages' }, (progress) => runWithProgress(vm, ['npm', 'install'], { cwd: join(PROJECT, root), env: projectEnvironment() }, progress));
    }
    return true;
  },

  async run(vm, tests, { onMessage, onOutput, signal }) {
    await writeReporters(vm);
    for (const { runner: { root, name }, files, patterns } of plansFor(tests)) {
      if (signal.aborted) return;
      const { program, reporter: [reporter], command } = RUNNERS[name];
      const cwd = join(PROJECT, root);
      const path = program && `${cwd}/node_modules/${program}`;
      if (path && !await vscode.workspace.fs.stat(vscode.Uri.file(path)).then(() => true, () => false)) {
        onMessage({ lacks: root, text: `${name} is not installed.\n` });
        continue;
      }
      const args = command({ reporter: `${REPORTERS}/${reporter}`, pattern: patterns.join('|'), files: [...files].map((file) => relative(root, file)) });
      const process = await vm.spawn('node', [...path ? [path] : [], ...args], { pty: false, cwd, env: { ...projectEnvironment(), NO_COLOR: '1' } });
      const stop = () => process.kill('SIGINT');
      signal.addEventListener('abort', stop);
      const print = async () => {
        for await (const text of process.stderr.pipeThrough(new TextDecoderStream())) onOutput(text);
      };
      const read = async () => {
        for await (const line of linesOf(process.stdout)) {
          const at = line.indexOf(MARK);
          if (at < 0) onOutput(`${line}\n`);
          else {
            if (at) onOutput(`${line.slice(0, at)}\n`);
            onMessage(converted(JSON.parse(line.slice(at + 1))));
          }
        }
      };
      await Promise.all([print(), read()]);
      signal.removeEventListener('abort', stop);
    }
  },
};
