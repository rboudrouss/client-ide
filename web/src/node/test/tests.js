import { withoutOwnFrames } from '../util.js';
import { MockTracker } from './mocks.js';

const FRAME = /(?:\(|at )(?:file:\/\/)?(\/[^\s()]+):(\d+):(\d+)\)?$/m;
const HOOKS = ['before', 'after', 'beforeEach', 'afterEach'];
const NO_OPERATION = () => {};
export const FAILURE = 'ERR_TEST_FAILURE';

export function failure(failureType, cause) {
  if (cause instanceof Error) Object.defineProperty(cause, 'stack', { value: withoutOwnFrames(cause.stack), configurable: true, writable: true });
  return Object.assign(new Error(cause instanceof Error ? cause.message : String(cause), { cause }), { code: FAILURE, failureType });
}
const cancelled = (cause) => failure('cancelledByParent', cause);

function placeOf({ stack }) {
  const [, file, line, column] = FRAME.exec(stack) ?? [];
  return file ? { file: decodeURIComponent(file), line: Number(line), column: Number(column) } : {};
}

function parametersOf(given) {
  const name = typeof given[0] === 'string' ? given[0] : undefined;
  const options = given.find((each) => each !== null && typeof each === 'object') ?? {};
  const body = given.find((each) => typeof each === 'function');
  return { name: name || body?.name || '<anonymous>', options, body: body ?? NO_OPERATION };
}

function run(body, self, given) {
  if (body.length <= given.length) return Promise.resolve(body.apply(self, given));
  return new Promise((resolve, reject) => {
    const returned = body.call(self, ...given, (error) => (error ? reject(error) : resolve()));
    if (typeof returned?.then === 'function') reject(failure('callbackAndPromisePresent', 'passed a callback but also returned a Promise'));
  });
}

class Test {
  children = [];
  hooks = Object.fromEntries(HOOKS.map((name) => [name, []]));
  isDone = false;
  error;
  skipped;
  todo;
  notes = [];
  #harness;
  #waiting = [];
  #running = 0;
  #reported = 0;
  #events = [];
  #started;
  #cancellation = new AbortController();
  #hasRunBefore;
  #shown = 0;

  constructor(harness, parent, { name, options, body, place = {}, isSuite = false }) {
    Object.assign(this, { parent, name, options, body, place, isSuite });
    this.#harness = harness;
    this.nesting = parent ? parent.nesting + 1 : -1;
    this.concurrency = { true: Infinity, false: 1 }[options.concurrency] ?? options.concurrency ?? (parent?.isSuite ? parent.concurrency : 1);
    this.timeout = options.timeout ?? (isSuite ? Infinity : harness.settings.timeout ?? Infinity);
    this.skipped = options.skip || undefined;
    this.todo = options.todo || undefined;
    this.context = isSuite ? new SuiteContext(this) : new TestContext(this, harness);
  }

  get signal() {
    return this.#cancellation.signal;
  }

  get path() {
    return this.parent ? [...this.parent.path, this.name] : [];
  }

  get #matches() {
    const { patterns } = this.#harness.settings;
    if (!patterns.length || !this.parent) return !patterns.length;
    return patterns.some((pattern) => pattern.test(this.name)) || (this.parent.parent && this.parent.#matches) || patterns.some((pattern) => pattern.test(this.path.join(' ')));
  }

  get #isExcluded() {
    const { excluded } = this.#harness.settings;
    return excluded.some((pattern) => pattern.test(this.name) || pattern.test(this.path.join(' '))) || Boolean(this.parent?.parent && this.parent.#isExcluded);
  }

  get #isOnly() {
    return Boolean(this.options.only) || this.children.some((child) => child.#isOnly);
  }

  get isWanted() {
    if (this.isSuite && this.children.length) return this.children.some((child) => child.isWanted);
    const isAsked = !this.#harness.settings.onlyOnly || this.options.only || this.#hasOnlyAbove;
    return isAsked && !this.#isExcluded && this.#matches;
  }

  get #hasOnlyAbove() {
    return Boolean(this.parent?.parent && ((this.parent.options.only && !this.parent.children.some((child) => child.#isOnly)) || this.parent.#hasOnlyAbove || !this.parent.isSuite));
  }

  add(child) {
    this.children.push(child);
    child.finished = new Promise((resolve) => { child.finish = resolve; });
    if (child.isSuite) child.build();
    this.#waiting.push(child);
    if (!this.isSuite) queueMicrotask(() => this.advance());
    return child.finished;
  }

  build() {
    if (this.skipped) return;
    try {
      this.#harness.within(this, () => {
        const built = this.body.call(this.context, this.context);
        if (typeof built?.then === 'function') this.built = built.then(undefined, (error) => { this.error = failure('testCodeFailure', error); });
      });
    } catch (error) {
      this.error = failure('testCodeFailure', error);
    }
  }

  advance() {
    while (this.#waiting.length && this.#running < this.concurrency) {
      this.#running++;
      const child = this.#waiting.shift();
      Promise.resolve(child.built).then(() => child.run()).then(() => {
        this.#running--;
        this.#report();
        child.finish();
        this.advance();
      });
    }
    if (this.isIdle) this.whenIdle?.();
  }

  get isIdle() {
    return !this.#running && !this.#waiting.length;
  }

  #settled() {
    this.advance();
    return this.isIdle ? undefined : new Promise((resolve) => { this.whenIdle = resolve; });
  }

  emit(type, data) {
    if (!this.parent) this.#harness.report(type, data);
    else if (this.parent.children[this.parent.#reported] === this) this.parent.emit(type, data);
    else this.#events.push([type, data]);
  }

  #report() {
    for (let child = this.children[this.#reported]; child?.isDone; child = this.children[this.#reported]) {
      if (child.isWanted) child.#announce();
      this.#reported++;
      const next = this.children[this.#reported];
      next?.#events.splice(0).forEach((event) => this.emit(...event));
    }
  }

  #start() {
    if (this.#started || !this.parent) return;
    this.#started = true;
    this.parent.#start();
    this.emit('test:start', this.#described());
  }

  #described() {
    return { nesting: this.nesting, name: this.name, ...this.place };
  }

  #announce() {
    this.#start();
    if (this.#shown) this.emit('test:plan', { nesting: this.nesting + 1, count: this.#shown, ...this.place });
    const testNumber = ++this.parent.#shown;
    const details = { duration_ms: this.duration, type: this.isSuite ? 'suite' : 'test', ...this.error && { error: this.error } };
    this.emit(this.error ? 'test:fail' : 'test:pass', { ...this.#described(), testNumber, details, ...this.skipped !== undefined && { skip: this.skipped }, ...this.todo !== undefined && { todo: this.todo } });
    this.notes.forEach((message) => this.emit('test:diagnostic', { nesting: this.nesting, message, level: 'info', ...this.place }));
    this.#harness.count(this);
  }

  async before() {
    this.#hasRunBefore ??= (async () => {
      await this.parent?.before();
      for (const hook of this.hooks.before) await this.#hook(hook);
    })();
    return this.#hasRunBefore;
  }

  async #hook({ body, options }, self = this.context) {
    try {
      await this.#limited(() => run(body, self, [self]), options.timeout ?? Infinity);
    } catch (error) {
      throw error?.code === FAILURE ? error : failure('hookFailed', error);
    }
  }

  async around(name, context) {
    await this.parent?.around(name, context);
    for (const hook of this.hooks[name]) await this.#hook(hook, context);
  }

  async #limited(body, limit = this.timeout) {
    const { setTimeout, clearTimeout } = this.#harness.timers;
    const { promise: stopped, reject } = Promise.withResolvers();
    const timer = limit === Infinity ? undefined : setTimeout(() => {
      const error = failure('testTimeoutFailure', `test timed out after ${limit}ms`);
      this.#cancellation.abort(error);
      reject(error);
    }, limit);
    const abort = () => reject(cancelled(this.options.signal.reason));
    const cancel = () => reject(this.signal.reason);
    this.options.signal?.addEventListener('abort', abort, { once: true });
    this.signal.addEventListener('abort', cancel, { once: true });
    try {
      if (this.options.signal?.aborted) abort();
      return await Promise.race([body(), stopped]);
    } finally {
      clearTimeout(timer);
      this.options.signal?.removeEventListener('abort', abort);
      this.signal.removeEventListener('abort', cancel);
    }
  }

  cancel(message) {
    if (this.isDone) return;
    this.children.forEach((child) => child.cancel(message));
    this.stop(cancelled(message));
  }

  stop(error) {
    this.#cancellation.abort(error);
  }

  async run() {
    if (!this.isWanted) return this.#end();
    this.#harness.report('test:dequeue', { ...this.#described(), type: this.isSuite ? 'suite' : 'test' });
    this.begun = performance.now();
    if (this.skipped) return this.#end();
    if (this.signal.aborted) this.error = this.signal.reason;
    else await this.#attempt(() => (this.isSuite ? this.#runSuite() : this.#runTest()));
    const failed = this.children.filter((child) => child.error && !child.todo).length;
    if (failed) this.error ??= failure('subtestsFailed', `${failed} subtest${failed > 1 ? 's' : ''} failed`);
    return this.#end();
  }

  async #attempt(step) {
    try {
      await step();
    } catch (error) {
      this.error ??= error?.code === FAILURE ? error : failure('testCodeFailure', error);
    }
  }

  async #runSuite() {
    if (this.error) {
      this.children = [];
      this.#waiting = [];
      return;
    }
    await this.before().catch(NO_OPERATION);
    await this.#settled();
    await this.runAfter();
  }

  async #runTest() {
    this.#harness.active.add(this);
    await this.#attempt(async () => {
      await this.parent.before();
      await this.parent.around('beforeEach', this.context);
      await this.#limited(() => this.#harness.within(this, () => run(this.body, this.context, [this.context])));
      await this.#settled();
      this.context.checkPlan();
    });
    await this.#attempt(() => this.runAfter());
    await this.#attempt(() => this.parent.around('afterEach', this.context));
    this.context.mock.reset();
    this.#harness.active.delete(this);
  }

  async runAfter() {
    for (const hook of this.hooks.after) await this.#hook(hook);
  }

  #end() {
    this.duration = this.begun === undefined ? 0 : performance.now() - this.begun;
    this.isDone = true;
    this.#cancellation.abort();
  }
}

class SuiteContext {
  #test;

  constructor(test) {
    this.#test = test;
  }

  get name() { return this.#test.name; }
  get fullName() { return this.#test.path.join(' > '); }
  get filePath() { return this.#test.place.file; }
  get signal() { return this.#test.signal; }
}

class TestContext {
  #test;
  #harness;
  #planned;
  #assertions = 0;
  #assert;
  #mock;

  constructor(test, harness) {
    this.#test = test;
    this.#harness = harness;
  }

  get name() { return this.#test.name; }
  get fullName() { return this.#test.path.join(' > '); }
  get filePath() { return this.#test.place.file; }
  get signal() { return this.#test.signal; }
  get error() { return this.#test.error?.cause ?? null; }
  get passed() { return this.#test.isDone && !this.#test.error; }
  get attempt() { return 0; }
  get mock() {
    this.#mock ??= this.#harness.mockTracker();
    return this.#mock;
  }

  get assert() {
    this.#assert ??= Object.fromEntries(this.#harness.assertions().map(([name, check]) => [name, (...given) => {
      this.#assertions++;
      return check.apply(this, given);
    }]));
    return this.#assert;
  }

  before = (body, options = {}) => { this.#test.hooks.before.push({ body, options }); };
  after = (body, options = {}) => { this.#test.hooks.after.push({ body, options }); };
  beforeEach = (body, options = {}) => { this.#test.hooks.beforeEach.push({ body, options }); };
  afterEach = (body, options = {}) => { this.#test.hooks.afterEach.push({ body, options }); };
  diagnostic = (message) => { this.#test.notes.push(message); };
  skip = (message) => { this.#test.skipped = message ?? true; };
  todo = (message) => { this.#test.todo = message ?? true; };
  runOnly = () => {};
  plan = (count) => { this.#planned = count; };
  test = (...given) => {
    this.#assertions++;
    return this.#harness.declare(this.#test, given, new Error());
  };

  waitFor = async (condition, { interval = 50, timeout = 1000 } = {}) => {
    const { promises } = this.#harness.timers;
    const end = performance.now() + timeout;
    for (;;) {
      try {
        return await condition();
      } catch (error) {
        if (performance.now() >= end) throw Object.assign(new Error('waitFor() timed out'), { cause: error });
        await promises.setTimeout(interval);
      }
    }
  };

  checkPlan() {
    if (this.#planned !== undefined && this.#planned !== this.#assertions) throw failure('testCodeFailure', `plan expected ${this.#planned} assertions but received ${this.#assertions}`);
  }
}

export class Harness {
  counts = { tests: 0, failed: 0, passed: 0, cancelled: 0, skipped: 0, todo: 0, topLevel: 0, suites: 0 };
  registered = new Map();
  active = new Set();
  hasLoaded = false;
  #current;
  #root;
  #runtime;
  #begun = performance.now();

  constructor(runtime, settings, report) {
    this.#runtime = runtime;
    this.settings = settings;
    this.report = report;
    this.timers = { ...runtime.timers, promises: { ...runtime.timers.promises } };
    this.#root = new Test(this, undefined, { name: '<root>', options: {}, body: NO_OPERATION });
    this.#current = this.#root;
  }

  mockTracker = () => new MockTracker(this.#runtime.timers, this.#runtime.unavailable('mock.module'));

  assertions() {
    const { assert } = this.#runtime.modules;
    const unavailable = { snapshot: this.#runtime.unavailable('snapshot'), fileSnapshot: this.#runtime.unavailable('fileSnapshot') };
    return [...Object.entries({ ...assert.strict ?? assert, ...unavailable }), ...this.registered].filter(([name, check]) => typeof check === 'function' && !['AssertionError', 'strict'].includes(name));
  }

  within(test, body) {
    const previous = this.#current;
    this.#current = test;
    try {
      return body();
    } finally {
      this.#current = previous;
    }
  }

  declare(parent, given, { stack }, own = {}) {
    const { name, options, body } = parametersOf(given);
    const { isSuite, ...more } = own;
    return parent.add(new Test(this, parent, { name, options: { ...options, ...more }, body, place: placeOf({ stack }), isSuite }));
  }

  get #parent() {
    return this.hasLoaded && this.#current === this.#root ? [...this.active].at(-1) ?? this.#root : this.#current;
  }

  receive(error) {
    const test = [...this.active].at(-1);
    test?.stop(failure('uncaughtException', error));
    return Boolean(test);
  }

  #declaring = (own) => (...given) => this.declare(this.#parent, given, new Error(), own);
  #declarer = (own) => Object.assign(this.#declaring(own), { skip: this.#declaring({ ...own, skip: true }), todo: this.#declaring({ ...own, todo: true }), only: this.#declaring({ ...own, only: true }) });
  #hook = (name) => (body, options = {}) => { this.#parent.hooks[name].push({ body, options }); };

  createModule() {
    const test = this.#declarer({ isSuite: false });
    const suite = this.#declarer({ isSuite: true });
    return Object.assign(test, Object.fromEntries(HOOKS.map((name) => [name, this.#hook(name)])), {
      test, it: test, suite, describe: suite, mock: this.mockTracker(),
      assert: { register: (name, check) => this.registered.set(name, check) },
      snapshot: { setDefaultSnapshotSerializers() {}, setResolveSnapshotPath() {} },
    });
  }

  get hasTests() {
    return this.#root.children.length > 0;
  }

  count({ isSuite, error, todo, skipped, nesting }) {
    if (isSuite) return void this.counts.suites++;
    this.counts.tests++;
    if (nesting === 0) this.counts.topLevel++;
    if (skipped !== undefined) this.counts.skipped++;
    else if (todo !== undefined) this.counts.todo++;
    else if (['cancelledByParent', 'testTimeoutFailure'].includes(error?.failureType)) this.counts.cancelled++;
    else if (error) this.counts.failed++;
    else this.counts.passed++;
  }

  async end() {
    if (!this.#root.isIdle) {
      this.#root.cancel('Promise resolution is still pending but the event loop has already resolved');
      await new Promise((resolve) => { this.#root.whenIdle = resolve; });
    }
    try {
      await this.#root.runAfter();
    } catch (error) {
      this.report('test:diagnostic', { nesting: 0, message: String(error.cause?.stack ?? error.message), level: 'error' });
      this.counts.failed++;
    }
    const duration = performance.now() - this.#begun;
    this.report('test:plan', { nesting: 0, count: this.#root.children.filter((child) => child.isWanted).length });
    return { counts: this.counts, duration_ms: duration, success: !this.counts.failed && !this.counts.cancelled };
  }
}

export function summarize(report, { counts, duration_ms: duration, success }, file) {
  for (const [name, count] of [['tests', counts.tests], ['suites', counts.suites], ['pass', counts.passed], ['fail', counts.failed], ['cancelled', counts.cancelled], ['skipped', counts.skipped], ['todo', counts.todo], ['duration_ms', duration]]) {
    report('test:diagnostic', { nesting: 0, message: `${name} ${count}`, level: 'info' });
  }
  report('test:summary', { success, counts, duration_ms: duration, file });
}
