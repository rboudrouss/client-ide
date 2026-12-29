import { inspect } from 'node:util';

const MARK = '\u001e';
const shown = (value) => (typeof value === 'string' ? value : inspect(value, { depth: 20, sorted: true, breakLength: 1 }));
const causeOf = ({ cause, message }) => (cause instanceof Error || cause?.stack ? cause : { message: String(cause ?? message) });

function compared({ expected, actual }) {
  return expected === undefined && actual === undefined ? {} : { expected: shown(expected), actual: shown(actual) };
}

export default async function* report(events) {
  const names = [];
  const outputs = new Map();
  for await (const { type, data } of events) {
    if (type === 'test:stdout' || type === 'test:stderr') {
      outputs.set(data.file, (outputs.get(data.file) ?? '') + data.message);
      yield data.message;
    } else if (type === 'test:start') {
      names.length = data.nesting;
      names.push(data.name);
      yield `${MARK}${JSON.stringify({ started: true, file: data.file, names, line: data.line })}\n`;
    } else if (type === 'test:pass' || type === 'test:fail') {
      const { file, line, nesting, name, skip, details: { error, duration_ms: duration } } = data;
      names.length = nesting + 1;
      const isFile = nesting === 0 && file?.endsWith(`/${name}`);
      const cause = error && error.failureType !== 'subtestsFailed' ? causeOf(error) : undefined;
      const outcome = skip !== undefined ? 'skipped' : type === 'test:pass' || data.todo ? 'passed' : 'failed';
      const text = cause && inspect(cause, { colors: false });
      if (isFile) {
        if (error) yield `${MARK}${JSON.stringify({ broken: true, file, text: outputs.get(file) || text })}\n`;
      } else yield `${MARK}${JSON.stringify({ outcome, file, names, line, seconds: duration / 1000, text, ...cause && { message: cause.message, ...compared(cause) } })}\n`;
    }
  }
}
