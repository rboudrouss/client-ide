const { inspect } = require('node:util');

const MARK = '\u001e';
const OUTCOMES = { passed: 'passed', failed: 'failed', pending: 'skipped', skipped: 'skipped', disabled: 'skipped', todo: 'skipped' };
const shown = (value) => (typeof value === 'string' ? value : inspect(value, { depth: 20, sorted: true, breakLength: 1 }));
const send = (message) => process.stdout.write(`${MARK}${JSON.stringify(message)}\n`);
const plain = (text) => text.replaceAll(/\u001b\[[\d;]*m/g, '');

function compared([{ matcherResult } = {}]) {
  if (!matcherResult || (matcherResult.expected === undefined && matcherResult.actual === undefined)) return {};
  return { expected: shown(matcherResult.expected), actual: shown(matcherResult.actual) };
}

module.exports = class Reporter {
  #reported = new Set();

  onTestCaseStart({ path }, { ancestorTitles, title }) {
    send({ started: true, file: path, names: [...ancestorTitles, title] });
  }

  #send(file, { ancestorTitles, title, status, duration, failureMessages = [], failureDetails = [], location }) {
    const names = [...ancestorTitles, title];
    const key = JSON.stringify([file, names]);
    if (this.#reported.has(key)) return;
    this.#reported.add(key);
    const text = plain(failureMessages.join('\n'));
    send({ file, names, line: location?.line, outcome: OUTCOMES[status], seconds: (duration ?? 0) / 1000, text, message: text.split('\n    at ')[0], ...compared(failureDetails) });
  }

  onTestCaseResult({ path }, result) {
    this.#send(path, result);
  }

  onTestResult({ path }, { testExecError, failureMessage, testResults, console: printed = [] }) {
    printed?.forEach(({ message }) => process.stdout.write(`${message}\n`));
    if (testExecError || (!testResults.length && failureMessage)) send({ broken: true, file: path, text: plain(failureMessage ?? testExecError.message) });
    testResults.forEach((result) => this.#send(path, result));
  }
};
