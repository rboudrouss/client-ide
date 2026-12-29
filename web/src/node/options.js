const VALUED = { '-r': 'required', '--require': 'required', '--import': 'imported', '-C': 'conditions', '--conditions': 'conditions', '-e': 'source', '--eval': 'source', '-pe': 'printed', '-p': 'printed', '--print': 'printed', '--input-type': 'type' };
const TEST_VALUED = { '--test-name-pattern': 'patterns', '--test-skip-pattern': 'excluded', '--test-reporter': 'reporters', '--test-reporter-destination': 'destinations', '--test-timeout': 'timeout', '--test-concurrency': 'concurrency', '--test-isolation': 'isolation', '--experimental-test-isolation': 'isolation' };
const TEST_FLAGS = { '--test': 'isRunner', '--test-only': 'onlyOnly', '--test-force-exit': 'exits' };
const FOR_FILES = ['patterns', 'excluded', 'timeout', 'onlyOnly'];
const IGNORED = /^--(no-warnings|no-deprecation|trace-\w+|enable-source-maps|stack-trace-limit|max-old-space-size|max-semi-space-size|stack-size|experimental-(strip-types|transform-types|import-meta-resolve|json-modules|wasm-modules|require-module|detect-module|default-type|global-\w+|fetch|abortcontroller|repl-await|top-level-await)|no-experimental-[\w-]+|disable-warning|unhandled-rejections|preserve-symlinks|expose-gc|dns-result-order|network-family-autoselection.*|harmony.*|interpreted-frames-native-stack|jitless|title|use-(system|openssl|bundled)-ca)(=|$)/;

function patternFrom(text) {
  const [, source, flags] = /^\/(.*)\/([a-z]*)$/.exec(text) ?? [undefined, text, ''];
  return new RegExp(source, flags);
}

function testOption(tests, name, value) {
  const key = TEST_VALUED[name] ?? TEST_FLAGS[name];
  if (FOR_FILES.includes(key)) tests.forFiles.push(value === undefined ? name : `${name}=${value}`);
  if (key === 'patterns' || key === 'excluded') tests[key].push(patternFrom(value));
  else if (Array.isArray(tests[key])) tests[key].push(value);
  else tests[key] = value === undefined ? true : Number(value) || value;
}

export function parseOptions(args, fromEnvironment = '') {
  const tests = { patterns: [], excluded: [], reporters: [], destinations: [], forFiles: [] };
  const options = { required: [], imported: [], conditions: [], execArgv: [], tests };
  const read = (list, isMain) => {
    let i = 0;
    for (; i < list.length; i++) {
      const arg = list[i];
      if (isMain && (arg === '-' || !arg.startsWith('-'))) break;
      if (isMain && arg === '--') {
        i++;
        break;
      }
      const [name, ...rest] = arg.split('=');
      if (isMain) options.execArgv.push(arg);
      if (name in VALUED || name in TEST_VALUED) {
        const value = rest.length ? rest.join('=') : list[++i];
        if (value === undefined) return undefined;
        if (isMain && !rest.length) options.execArgv.push(value);
        const key = VALUED[name];
        if (name in TEST_VALUED) testOption(tests, name, value);
        else if (Array.isArray(options[key])) options[key].push(value);
        else if (key === 'printed') Object.assign(options, { source: value, isPrinted: true });
        else options[key] = value;
      } else if (arg === '-v' || arg === '--version') options.isVersion = true;
      else if (arg in TEST_FLAGS) testOption(tests, arg);
      else if (!IGNORED.test(arg)) return undefined;
    }
    return list.slice(i);
  };
  if (!read(fromEnvironment.split(/\s+/).filter(Boolean), false)) return undefined;
  const rest = read(args, true);
  if (!rest) return undefined;
  if (options.source === undefined && !tests.isRunner) options.script = rest.shift();
  return { ...options, args: rest };
}
