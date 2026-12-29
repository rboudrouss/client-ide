import { availableProcesses, filesToTest, runFiles } from './files.js';
import { sentEvent } from './messages.js';
import { createReporters } from './reporters.js';
import { Harness, summarize } from './tests.js';

const CONTEXT = 'NODE_TEST_CONTEXT';
const IN_PAGE = 'client-ide';

class Events {
  #waiting = [];
  #wake = () => {};
  #hasEnded = false;

  add(event) {
    this.#waiting.push(event);
    this.#wake();
  }

  end() {
    this.#hasEnded = true;
    this.#wake();
  }

  async* [Symbol.asyncIterator]() {
    for (;;) {
      while (this.#waiting.length) yield this.#waiting.shift();
      if (this.#hasEnded) return;
      await new Promise((resolve) => { this.#wake = resolve; });
    }
  }
}

function writerTo(destination, { process, modules }) {
  if (destination === 'stdout' || destination === 'stderr') return (text) => process[destination].write(text);
  modules.fs.writeFileSync(destination, '');
  return (text) => modules.fs.appendFileSync(destination, text);
}

export function createTesting(runtime) {
  const { process } = runtime;
  const { tests: options = {} } = runtime;
  const settings = { patterns: options.patterns ?? [], excluded: options.excluded ?? [], onlyOnly: options.onlyOnly, timeout: options.timeout };
  const isChild = process.env[CONTEXT] === IN_PAGE;
  delete process.env[CONTEXT];
  const reporters = createReporters({ cwd: () => process.cwd(), hasColors: () => Boolean(process.env.FORCE_COLOR || (process.stdout.isTTY && !process.env.NO_COLOR)) });
  let harness;
  let module;

  async function reporterNamed(name) {
    if (Object.hasOwn(reporters, name)) return reporters[name];
    const { default: found } = await runtime.loader.import(name, process.cwd());
    return found;
  }

  async function report(events, name, write) {
    const reporter = await reporterNamed(name);
    const isTransform = typeof reporter?.write === 'function' || typeof reporter?.prototype?.write === 'function';
    if (!isTransform) {
      for await (const text of reporter(events)) write(text);
      return;
    }
    const stream = typeof reporter === 'function' ? new reporter() : reporter;
    stream.on('data', write);
    const ended = new Promise((resolve) => { stream.on('end', resolve); });
    for await (const event of events) stream.write(event);
    stream.end();
    await ended;
  }

  function startReporters() {
    if (isChild) return { add: (event) => process.send(sentEvent(event)), finish: async () => {} };
    const names = options.reporters?.length ? options.reporters : ['spec'];
    const all = names.map((name, i) => {
      const events = new Events();
      return { events, finished: report(events, name, writerTo(options.destinations?.[i] ?? 'stdout', runtime)) };
    });
    return {
      add: (event) => all.forEach(({ events }) => events.add(event)),
      finish: () => Promise.all(all.map(({ events, finished }) => {
        events.end();
        return finished;
      })),
    };
  }

  function start() {
    const reporting = startReporters();
    const add = (type, data) => reporting.add({ type, data });
    harness = new Harness(runtime, settings, add);
    const end = async () => {
      if (!harness.hasTests) return;
      const summary = await harness.end();
      if (!isChild) summarize(add, summary);
      if (!summary.success) process.exitCode ||= 1;
      await reporting.finish();
    };
    process.once('beforeExit', () => runtime.activity.track(end()));
    return harness.createModule();
  }

  async function runAll(patterns) {
    const reporting = startReporters();
    const add = (type, data) => reporting.add({ type, data });
    const files = filesToTest(runtime, patterns);
    if (patterns.length && !files.length) {
      process.stderr.write(`Could not find '${patterns.join(', ')}'\n`);
      process.exit(1);
    }
    const summary = await runFiles(runtime, files, { settings, concurrency: options.concurrency ?? availableProcesses(), flags: [...options.required.map((name) => `--require=${name}`), ...options.imported.map((name) => `--import=${name}`), ...options.forFiles], env: { [CONTEXT]: IN_PAGE } }, add);
    summarize(add, summary);
    if (!summary.success) process.exitCode = 1;
    await reporting.finish();
  }

  return {
    runAll,
    get module() {
      module ??= start();
      return module;
    },
    receive: (error) => harness?.receive(error),
    hasLoaded: () => { if (harness) harness.hasLoaded = true; },
    reporters: { ...reporters, lcov: runtime.unavailable('lcov') },
  };
}
