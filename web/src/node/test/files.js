import { basename, join, relative, resolve } from '@jspm/core/nodelibs/path';
import { patternOf } from '../glob.js';
import { receivedEvent } from './messages.js';
import { failure } from './tests.js';

const NAMED = /^(test|test-.+|.+[.\-_]test)\.[cm]?[jt]s$/;
const IN_DIRECTORY = /(^|\/)test\/.*\.[cm]?[jt]s$/;
const DECLARATIONS = /\.d\.[cm]?ts$/;
const COUNTED = { true: 'passed', false: 'failed' };

export const availableProcesses = () => Math.max(1, navigator.hardwareConcurrency - 1);
const isTest = (path) => !DECLARATIONS.test(path) && (NAMED.test(basename(path)) || IN_DIRECTORY.test(path));

export function filesToTest({ process, modules: { fs } }, patterns) {
  const root = process.cwd();
  const direct = patterns.map((pattern) => resolve(root, pattern));
  if (patterns.length && direct.every((path) => fs.statSync(path, { throwIfNoEntry: false })?.isFile())) return [...new Set(direct)];
  const globs = direct.map(patternOf);
  const wanted = (path) => (globs.length ? globs.some((glob) => glob.test(path)) : isTest(relative(root, path)));
  const found = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== '.git') visit(path);
      } else if (wanted(path)) found.push(path);
    }
  };
  visit(root);
  return found.sort();
}

async function runFile({ process, modules: { child_process: { fork } } }, file, { env, flags }, add) {
  const child = fork(file, [], { cwd: process.cwd(), execArgv: flags, env: { ...process.env, ...env }, stdio: 'pipe' });
  const name = relative(process.cwd(), file);
  const begun = performance.now();
  let hasTests = false;
  child.on('message', ({ testEvent }) => {
    if (!testEvent) return;
    hasTests ||= testEvent.type === 'test:start';
    add(receivedEvent(testEvent));
  });
  const decoder = new TextDecoder();
  for (const output of ['stdout', 'stderr']) child[output].on('data', (chunk) => add({ type: `test:${output}`, data: { file, message: decoder.decode(chunk) } }));
  const [code, signal] = await new Promise((done) => { child.on('close', (...ended) => done(ended)); });
  if (hasTests) return;
  const place = { name, nesting: 0, file, line: 1, column: 1 };
  const passed = code === 0;
  const error = passed ? undefined : failure('testCodeFailure', 'test failed');
  add({ type: 'test:start', data: place });
  add({ type: passed ? 'test:pass' : 'test:fail', data: { ...place, testNumber: 1, details: { duration_ms: performance.now() - begun, type: 'test', ...error && { error: Object.assign(error, { exitCode: code, signal }) } } } });
}

function countInto(counts, { type, data }) {
  if (type !== 'test:pass' && type !== 'test:fail') return;
  if (data.details.type === 'suite') {
    counts.suites++;
    return;
  }
  counts.tests++;
  if (data.nesting === 0) counts.topLevel++;
  const isCancelled = ['cancelledByParent', 'testTimeoutFailure'].includes(data.details.error?.failureType);
  counts[data.skip !== undefined ? 'skipped' : data.todo !== undefined ? 'todo' : isCancelled ? 'cancelled' : COUNTED[type === 'test:pass']]++;
}

export async function runFiles(runtime, files, { concurrency, ...settings }, add) {
  const counts = { tests: 0, failed: 0, passed: 0, cancelled: 0, skipped: 0, todo: 0, topLevel: 0, suites: 0 };
  const begun = performance.now();
  const waiting = files.map((file) => ({ file, events: [], hasEnded: false }));
  let current = 0;
  let shown = 0;
  const send = ({ type, data }) => {
    if (type === 'test:plan' && data.nesting === 0) return;
    const event = { type, data: data.testNumber && data.nesting === 0 ? { ...data, testNumber: ++shown } : data };
    countInto(counts, event);
    add(type, event.data);
  };
  const advance = () => {
    for (; current < waiting.length; current++) {
      waiting[current].events.splice(0).forEach(send);
      if (!waiting[current].hasEnded) return;
    }
  };
  const left = waiting.entries();
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, async () => {
    for (const [position, job] of left) {
      await runFile(runtime, job.file, settings, (event) => {
        if (position === current || event.type === 'test:dequeue') send(event);
        else job.events.push(event);
      });
      job.hasEnded = true;
      advance();
    }
  }));
  add('test:plan', { nesting: 0, count: shown });
  return { counts, duration_ms: performance.now() - begun, success: !counts.failed && !counts.cancelled };
}
