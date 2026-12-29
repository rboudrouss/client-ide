const { inspect } = require('node:util');

const MARK = '\u001e';
const shown = (value) => (typeof value === 'string' ? value : inspect(value, { depth: 20, sorted: true, breakLength: 1 }));
const send = (message) => process.stdout.write(`${MARK}${JSON.stringify(message)}\n`);

module.exports = function report(runner) {
  const described = (test) => ({ file: test.file, names: test.titlePath() });
  runner.on('test', (test) => send({ started: true, ...described(test) }));
  runner.on('pass', (test) => send({ ...described(test), outcome: 'passed', seconds: test.duration / 1000 }));
  runner.on('pending', (test) => send({ ...described(test), outcome: 'skipped' }));
  runner.on('fail', (test, { message, stack, expected, actual }) => send({
    ...described(test), outcome: 'failed', seconds: (test.duration ?? 0) / 1000, message, text: stack ?? message, ...expected === undefined && actual === undefined ? {} : { expected: shown(expected), actual: shown(actual) },
  }));
};
