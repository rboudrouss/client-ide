import util, { styleText } from '../util.js';
import { FAILURE } from './tests.js';

const SYMBOLS = { pass: '✔ ', fail: '✖ ', skip: '﹣ ', todo: '⚠ ', group: '▶ ', note: 'ℹ ' };
const indent = (nesting, width = 2) => ' '.repeat(nesting * width);
const lines = (text) => text.split(/\r?\n/);
const causeOf = (error) => (error?.code === FAILURE ? error.cause ?? error : error);

function marked({ skip, todo }) {
  const [reason, word] = skip !== undefined ? [skip, 'SKIP'] : [todo, 'TODO'];
  if (reason === undefined || reason === false) return '';
  return ` # ${typeof reason === 'string' && reason ? reason : word}`;
}

export function createReporters({ cwd, hasColors }) {
  const colored = (color, text) => (hasColors() ? styleText(color, text) : text);

  function described({ type, data }) {
    const { name, details, skip, todo } = data;
    const kind = skip !== undefined ? 'skip' : type === 'test:pass' ? 'pass' : todo !== undefined ? 'todo' : 'fail';
    const color = { skip: 'gray', pass: 'green', todo: 'yellow', fail: 'red' }[kind];
    return `${colored(color, SYMBOLS[kind] + name)} ${colored('gray', `(${details.duration_ms.toFixed(6).replace(/\.?0+$/, '')}ms)`)}${marked(data)}`;
  }

  const explained = (error, prefix) => lines(util.inspect(causeOf(error), { colors: hasColors(), breakLength: Infinity })).map((line) => `${prefix}  ${line}`).join('\n');
  const placed = ({ file, line, column }) => (file ? `${file.startsWith(`${cwd()}/`) ? file.slice(cwd().length + 1) : file}:${line}:${column}` : 'an unknown place');

  async function* spec(events) {
    const opened = [];
    const failures = [];
    for await (const event of events) {
      const { type, data } = event;
      if (type === 'test:start') opened.push(data);
      else if (type === 'test:pass' || type === 'test:fail') {
        opened.pop();
        yield opened.filter(({ isShown }) => !isShown).map((parent) => {
          parent.isShown = true;
          return `${indent(parent.nesting)}${SYMBOLS.group}${parent.name}\n`;
        }).join('');
        if (type === 'test:fail' && data.details.error?.failureType !== 'subtestsFailed') failures.push(event);
        yield `${indent(data.nesting)}${described(event)}\n`;
      } else if (type === 'test:diagnostic') yield `${indent(data.nesting)}${colored(data.level === 'error' ? 'red' : 'blue', `${SYMBOLS.note}${data.message}`)}\n`;
      else if (type === 'test:stdout' || type === 'test:stderr') yield data.message;
    }
    if (!failures.length) return;
    yield `\n${colored('red', `${SYMBOLS.fail}failing tests:`)}\n`;
    for (const failed of failures) yield `\ntest at ${placed(failed.data)}\n${described(failed)}\n${explained(failed.data.details.error, '')}\n`;
  }

  const escaped = (text) => text.replaceAll('\\', '\\\\').replaceAll('#', '\\#').replaceAll('\n', '\\n');
  const quoted = (text) => `'${text.replaceAll("'", "\\'")}'`;
  const block = (name, text, prefix) => (text.includes('\n') ? `${prefix}${name}: |-\n${lines(text).map((line) => `${prefix}  ${line}\n`).join('')}` : `${prefix}${name}: ${quoted(text)}\n`);

  function* tapDetails({ details: { duration_ms: duration, type, error }, ...place }, prefix) {
    yield `${prefix}---\n${prefix}duration_ms: ${duration}\n${prefix}type: '${type}'\n`;
    if (error) {
      const cause = causeOf(error);
      yield `${prefix}location: ${quoted(place.file ? `${place.file}:${place.line}:${place.column}` : 'unknown')}\n${prefix}failureType: '${error.failureType}'\n${block('error', cause.message ?? String(cause), prefix)}`;
      if (cause.code) yield `${prefix}code: '${cause.code}'\n`;
      if (cause.name && cause.name !== 'Error') yield `${prefix}name: '${cause.name}'\n`;
      for (const name of ['expected', 'actual']) if (cause[name] !== undefined) yield block(name, util.inspect(cause[name]), prefix);
      if (cause.operator) yield `${prefix}operator: '${cause.operator}'\n`;
      const frames = lines(cause.stack ?? '').filter((line) => /^\s+at /.test(line)).map((line) => line.replace(/^\s+at /, ''));
      if (frames.length) yield block('stack', `${frames.join('\n')}\n`.trimEnd(), prefix);
    }
    yield `${prefix}...\n`;
  }

  async function* tap(events) {
    yield 'TAP version 13\n';
    for await (const { type, data } of events) {
      const prefix = indent(data.nesting ?? 0, 4);
      if (type === 'test:start') yield `${prefix}# Subtest: ${escaped(data.name)}\n`;
      else if (type === 'test:pass' || type === 'test:fail') {
        const reason = (word, value) => (value === undefined || value === false ? '' : ` # ${word}${typeof value === 'string' && value ? ` ${escaped(value)}` : ''}`);
        yield `${prefix}${type === 'test:pass' ? 'ok' : 'not ok'} ${data.testNumber} - ${escaped(data.name)}${reason('SKIP', data.skip)}${reason('TODO', data.todo)}\n`;
        yield* tapDetails(data, `${prefix}  `);
      } else if (type === 'test:plan') yield `${prefix}1..${data.count}\n`;
      else if (type === 'test:diagnostic') yield `${prefix}# ${escaped(data.message)}\n`;
      else if (type === 'test:stdout' || type === 'test:stderr') yield lines(data.message).filter(Boolean).map((line) => `# ${escaped(line)}\n`).join('');
    }
  }

  async function* dot(events) {
    const failures = [];
    let column = 0;
    for await (const event of events) {
      if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
      if (event.type === 'test:fail') failures.push(event);
      yield event.type === 'test:pass' ? '.' : 'X';
      if (++column % 20 === 0) yield '\n';
    }
    yield '\n';
    if (failures.length) yield `\n${colored('red', 'Failed tests:')}\n\n`;
    for (const failed of failures) yield `${described(failed)}\n${explained(failed.data.details.error, '')}\n`;
  }

  const xml = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  async function* junit(events) {
    yield '<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n';
    const levels = [[]];
    for await (const { type, data } of events) {
      if (type === 'test:start') levels[data.nesting + 1] = [];
      else if (type === 'test:diagnostic' && data.nesting === 0) levels[0].push(`\t<!-- ${data.message.replaceAll('--', '&#45;&#45;')} -->\n`);
      if (type !== 'test:pass' && type !== 'test:fail') continue;
      const { name, nesting, file, details: { duration_ms: duration, type: kind, error }, skip, todo } = data;
      const tab = '\t'.repeat(nesting + 1);
      const time = (duration / 1000).toFixed(6);
      const inner = levels[nesting + 1] ?? [];
      const own = [];
      if (skip !== undefined) own.push(`${tab}\t<skipped type="skipped" message="${xml(skip)}"/>\n`);
      if (todo !== undefined) own.push(`${tab}\t<skipped type="todo" message="${xml(todo)}"/>\n`);
      if (error) own.push(`${tab}\t<failure type="${xml(error.failureType)}" message="${xml(causeOf(error).message)}">\n${xml(util.inspect(causeOf(error)))}\n${tab}\t</failure>\n`);
      if (kind === 'suite' || inner.length) levels[nesting].push(`${tab}<testsuite name="${xml(name)}" time="${time}" tests="${inner.length}">\n${inner.join('')}${tab}</testsuite>\n`);
      else {
        const attributes = `name="${xml(name)}" time="${time}" classname="test"${file ? ` file="${xml(file)}"` : ''}`;
        levels[nesting].push(own.length ? `${tab}<testcase ${attributes}>\n${own.join('')}${tab}</testcase>\n` : `${tab}<testcase ${attributes}/>\n`);
      }
    }
    yield `${levels[0].join('')}</testsuites>\n`;
  }

  return { spec, tap, dot, junit };
}
