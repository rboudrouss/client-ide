import { inspect } from 'node:util';

const MARK = '\u001e';
const OUTCOMES = { passed: 'passed', pass: 'passed', failed: 'failed', fail: 'failed', skipped: 'skipped', skip: 'skipped', todo: 'skipped' };
const shown = (value) => (typeof value === 'string' ? value : inspect(value, { depth: 20, sorted: true, breakLength: 1 }));
const send = (message) => process.stdout.write(`${MARK}${JSON.stringify(message)}\n`);

function explained(errors = []) {
  if (!errors.length) return {};
  const [{ message, expected, actual }] = errors;
  const text = errors.map(({ name, message: said, stack, stacks = [] }) => {
    const frames = stacks.map(({ file, line, column, method }) => `    at ${method ? `${method} (${file}:${line}:${column})` : `${file}:${line}:${column}`}`);
    return [`${name ?? 'Error'}: ${said}`, ...frames.length ? frames : (stack ?? '').split('\n').filter((line) => /^\s+at /.test(line))].join('\n');
  }).join('\n\n');
  return { text, message, ...expected === undefined && actual === undefined ? {} : { expected: shown(expected), actual: shown(actual) } };
}

function described({ module, location, parent, name }) {
  const names = [name];
  for (let suite = parent; suite && suite !== module; suite = suite.parent) names.unshift(suite.name);
  return { file: module.moduleId, names, line: location?.line };
}

export default class Reporter {
  #hasReported = false;

  onTestCaseReady(test) {
    send({ started: true, ...described(test) });
  }

  onTestCaseResult(test) {
    this.#hasReported = true;
    const { state, errors } = test.result();
    send({ ...described(test), outcome: OUTCOMES[state], seconds: (test.diagnostic()?.duration ?? 0) / 1000, ...explained(errors) });
  }

  onTestModuleEnd(module) {
    this.#hasReported = true;
    const errors = module.errors();
    if (errors.length) send({ broken: true, file: module.moduleId, ...explained(errors) });
  }

  onUserConsoleLog({ content }) {
    process.stdout.write(content);
  }

  onTestRunEnd(_, errors = []) {
    if (errors.length) process.stdout.write(`${explained(errors).text}\n`);
  }

  onFinished(files = []) {
    if (this.#hasReported) return;
    const visit = (file, tasks, names) => tasks.forEach((task) => {
      const own = [...names, task.name];
      if (task.tasks) visit(file, task.tasks, own);
      else send({ file, names: own, line: task.location?.line, outcome: OUTCOMES[task.result?.state ?? task.mode], seconds: (task.result?.duration ?? 0) / 1000, ...explained(task.result?.errors) });
    });
    for (const { filepath, tasks, result } of files) {
      if (result?.errors?.length) send({ broken: true, file: filepath, ...explained(result.errors) });
      visit(filepath, tasks, []);
    }
  }
}
