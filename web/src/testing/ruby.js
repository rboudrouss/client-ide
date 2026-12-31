import { basename, dirname, join, relative } from '@jspm/core/nodelibs/path';
import { linesOf } from '../lines.js';
import { PROJECT } from '../projects/current.js';
import { projectEnvironment } from '../projects/environment.js';
import { readProjectFile } from '../projects/files.js';
import { installWith } from './install.js';
import { stepsOf } from './path.js';
import { asStep, testsIn } from './ruby-declared.js';
import MINITEST_REPORTER from './reporters/minitest.rb?raw';
import RSPEC_REPORTER from './reporters/rspec.rb?raw';

const REPORTERS = '/tmp/client-ide/reporters';
const MARK = '\u001e';
const LACKING = /Bundler::GemNotFound|Could not find .* in (locally installed gems|any of the sources)|command not found: rspec|No such file or directory -- rspec|cannot load such file -- minitest(?: \(|$)/m;
const flattened = (tests) => tests.flatMap((test) => [test, ...flattened(test.children)]);
const isSpec = (file) => /_spec\.rb$/.test(file);

async function rootOf(file) {
  for (let root = dirname(file); ; root = dirname(root)) {
    if (await readProjectFile(join(root, 'Gemfile')).catch(() => undefined) !== undefined) return { root, hasGemfile: true };
    if (root === '.') return { root: /^(.*?)\/?\b(?:spec|test)\//.exec(file)?.[1] || (/^(spec|test)\//.test(file) ? '.' : dirname(file)), hasGemfile: false };
  }
}

async function plansFor(tests) {
  const plans = new Map();
  for (const { id } of tests) {
    const [file] = id.split('::', 1);
    const { root, hasGemfile } = await rootOf(file);
    const isWhole = id === file;
    const key = [root, isSpec(file), isWhole || isSpec(file) ? '' : file].join('\0');
    const plan = plans.get(key) ?? { root, hasGemfile, isSpec: isSpec(file), files: new Map(), lines: new Map() };
    if (!plan.files.has(file)) plan.files.set(file, flattened(testsIn(file, await readProjectFile(file).catch(() => ''))));
    const lines = plan.lines.get(file) ?? [];
    const asked = plan.files.get(file).findLast((test) => `${id}::`.startsWith(`${test.id}::`));
    if (!isWhole && asked) lines.push(asked.lines);
    plan.lines.set(file, lines);
    plans.set(key, plan);
  }
  return [...plans.values()];
}

function commandOf({ root, hasGemfile, isSpec: isRSpec, files, lines }) {
  const paths = [...files.keys()].map((file) => relative(root, file));
  const bundled = (command) => (hasGemfile ? ['bundle', 'exec', ...command] : command);
  if (isRSpec) {
    const places = [...files.keys()].map((file, i) => [paths[i], ...lines.get(file).map(([first]) => first)].join(':'));
    return bundled([...hasGemfile ? [] : ['ruby', '-S'], 'rspec', '--require', `${REPORTERS}/rspec.rb`, '--format', 'ClientIdeFormatter', ...places]);
  }
  const asked = [...files].flatMap(([file, tests]) => tests.filter((test) => test.isCase && lines.get(file).some(([first, last]) => test.lines[0] >= first && test.lines[0] <= last)));
  const names = asked.map(({ name }) => (name.startsWith('test_') ? name : `test_.*${name.replaceAll(/#\{.*?\}/g, '\0').replaceAll(/[^\w\0]+/g, '.*').replaceAll('\0', '.*')}`));
  return bundled(['ruby', '-Ilib', '-Itest', '-r', `${REPORTERS}/minitest.rb`, '-e', 'files = ARGV.shift.split("\\0"); require "minitest/autorun"; files.each { |file| require File.expand_path(file) }',
    paths.join('\0'), ...names.length ? ['-n', `/^(${names.join('|')})$/`] : []]);
}

function idOf(plan, places, name) {
  const inProject = places.map(([path, line]) => [relative(PROJECT, path), line]);
  const [file] = inProject.find(([path]) => plan.files.has(path)) ?? [];
  if (!file) return undefined;
  const above = inProject.flatMap(([path, line]) => (path === file ? plan.files.get(file).filter((test) => test.lines[0] === line) : []));
  const test = above.at(-1);
  const isItself = test?.isCase && inProject.at(-1)[0] === file;
  return isItself && !test.isRepeated ? test.id : `${test?.id ?? file}::${asStep(name)}`;
}

function lineIn(file, trace) {
  const [, line] = new RegExp(`/${basename(file).replaceAll('.', '\\.')}:(\\d+)`).exec(trace?.join('\n')) ?? [];
  return line && Number(line);
}

const writeReporters = (vm) => vm.exec('sh', ['-c', 'mkdir -p "$0" && cd "$0" && printf %s "$1" > rspec.rb && printf %s "$2" > minitest.rb', REPORTERS, RSPEC_REPORTER, MINITEST_REPORTER]);

export const RUBY_TESTS = {
  language: 'ruby',
  files: '**/{*_spec,*_test,test_*}.rb',
  pathOf: stepsOf,
  install: installWith(['sh', '-c', '[ ! -e Gemfile ] || exec bundle install; gem install minitest rspec']),

  discover: (vm, files) => Promise.all(files.map(async (file) => {
    try {
      return { file, tests: testsIn(file, await readProjectFile(file)) };
    } catch (error) {
      return { file, error: error.message };
    }
  })),

  async run(vm, tests, { onMessage, onOutput, signal }) {
    await writeReporters(vm);
    for (const plan of await plansFor(tests)) {
      if (signal.aborted) return;
      const [program, ...args] = commandOf(plan);
      const process = await vm.spawn(program, args, { pty: false, cwd: join(PROJECT, plan.root), env: projectEnvironment() });
      const stop = () => process.kill('SIGINT');
      signal.addEventListener('abort', stop);
      let printed = '';
      let isStarted = false;
      const failed = new Set();
      const show = (text) => {
        printed += text;
        onOutput(text);
      };
      const print = async () => {
        for await (const text of process.stderr.pipeThrough(new TextDecoderStream())) show(text);
      };
      const read = async () => {
        for await (const line of linesOf(process.stdout)) {
          const at = line.indexOf(MARK);
          if (at) show(`${at < 0 ? line : line.slice(0, at)}\n`);
          if (at < 0) continue;
          const { places, name, started, trace, ...ended } = JSON.parse(line.slice(at + 1));
          const id = idOf(plan, places, name);
          if (!id) continue;
          isStarted = true;
          if (started) onMessage({ started: id, isCase: true });
          else if (!failed.has(id)) onMessage({ ended: id, line: lineIn(id.split('::', 1)[0], trace), ...ended });
          if (ended.outcome === 'failed') failed.add(id);
        }
      };
      await Promise.all([print(), read()]);
      signal.removeEventListener('abort', stop);
      if (isStarted || signal.aborted) continue;
      if (LACKING.test(printed)) onMessage({ lacks: plan.root, text: printed });
      else for (const file of plan.files.keys()) onMessage({ broken: file, text: printed });
    }
  },
};
