import util from './util.js';

const METHODS = Symbol('methods');

function methodsOf({ stdout, stderr = stdout, colorMode = 'auto', inspectOptions, groupIndentation = 2 }) {
  const indentation = ' '.repeat(groupIndentation);
  const counts = new Map();
  const started = new Map();
  let indent = '';

  const print = (stream) => (...args) => {
    const text = util.formatWithOptions({ colors: colorMode === 'auto' ? stream.isTTY : colorMode, ...inspectOptions }, ...args);
    stream.write(`${indent ? text.replace(/^/gm, indent) : text}\n`);
  };
  const [log, warn] = [print(stdout), print(stderr)];
  const elapsed = (label) => {
    const milliseconds = performance.now() - started.get(label);
    return `${label}: ${milliseconds < 1000 ? `${milliseconds.toFixed(3)}ms` : `${(milliseconds / 1000).toFixed(3)}s`}`;
  };

  const table = (data, columns) => {
    if (typeof data !== 'object' || data === null) return log(data);
    const rows = [...(data instanceof Map ? data : Object.entries(data))].map(([key, value]) => [key, typeof value === 'object' && value ? value : { Values: value }]);
    const names = columns ?? [...new Set(rows.flatMap(([, value]) => Object.keys(value)))];
    const show = (value) => (value === undefined ? '' : util.inspect(value));
    const lines = [['(index)', ...names], ...rows.map(([key, value]) => [String(key), ...names.map((name) => (name in value ? show(value[name]) : ''))])];
    const widths = lines[0].map((_, i) => Math.max(...lines.map((line) => line[i].length)) + 2);
    const rule = (left, middle, right) => left + widths.map((width) => '─'.repeat(width)).join(middle) + right;
    const row = (cells) => `│${cells.map((cell, i) => ` ${cell}`.padEnd(widths[i])).join('│')}│`;
    return log([rule('┌', '┬', '┐'), row(lines[0]), rule('├', '┼', '┤'), ...lines.slice(1).map(row), rule('└', '┴', '┘')].join('\n'));
  };

  return {
    log,
    info: log,
    debug: log,
    dirxml: log,
    warn,
    error: warn,
    dir: (value, options) => log(util.inspect(value, { customInspect: false, colors: stdout.isTTY, ...options })),
    table,
    trace: (...args) => warn(`Trace: ${util.format(...args)}\n${new Error().stack.split('\n').slice(2).join('\n')}`),
    assert: (condition, ...args) => condition || warn(...(typeof args[0] === 'string' ? [`Assertion failed: ${args[0]}`, ...args.slice(1)] : ['Assertion failed', ...args])),
    clear: () => stdout.isTTY && stdout.write('\u001b[1;1H\u001b[0J'),
    count: (label = 'default') => {
      counts.set(label, (counts.get(label) ?? 0) + 1);
      log(`${label}: ${counts.get(label)}`);
    },
    countReset: (label = 'default') => counts.delete(label),
    group: (...args) => {
      if (args.length) log(...args);
      indent += indentation;
    },
    groupCollapsed: (...args) => {
      if (args.length) log(...args);
      indent += indentation;
    },
    groupEnd: () => { indent = indent.slice(indentation.length); },
    time: (label = 'default') => started.set(label, performance.now()),
    timeLog: (label = 'default', ...args) => log(elapsed(label), ...args),
    timeEnd: (label = 'default') => {
      log(elapsed(label));
      started.delete(label);
    },
    timeStamp() {},
    profile() {},
    profileEnd() {},
  };
}

export function Console(...given) {
  if (!new.target) return new Console(...given);
  const options = typeof given[0]?.write === 'function' ? { stdout: given[0], stderr: given[1] } : given[0];
  Object.defineProperty(this, METHODS, { value: methodsOf(options) });
  for (const name of Object.keys(Console.prototype)) this[name] = this[name].bind(this);
}
for (const name of Object.keys(methodsOf({}))) Console.prototype[name] = { [name](...args) { return this[METHODS][name](...args); } }[name];
