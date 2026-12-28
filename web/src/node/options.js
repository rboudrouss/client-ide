const VALUED = { '-r': 'required', '--require': 'required', '--import': 'imported', '-e': 'source', '--eval': 'source', '-pe': 'printed', '-p': 'printed', '--print': 'printed', '--input-type': 'type' };
const IGNORED = /^--(no-warnings|no-deprecation|trace-\w+|enable-source-maps|stack-trace-limit|max-old-space-size|max-semi-space-size|stack-size|experimental-(strip-types|transform-types|import-meta-resolve|json-modules|wasm-modules|require-module|detect-module|default-type|global-\w+|fetch|abortcontroller|repl-await|top-level-await)|no-experimental-[\w-]+|disable-warning|unhandled-rejections|preserve-symlinks|expose-gc|dns-result-order|network-family-autoselection.*|harmony.*|interpreted-frames-native-stack|jitless|title|use-(system|openssl|bundled)-ca)(=|$)/;

export function parseOptions(args, fromEnvironment = '') {
  const options = { required: [], imported: [], execArgv: [] };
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
      if (name in VALUED) {
        const value = rest.length ? rest.join('=') : list[++i];
        if (value === undefined) return undefined;
        if (isMain && !rest.length) options.execArgv.push(value);
        const key = VALUED[name];
        if (Array.isArray(options[key])) options[key].push(value);
        else if (key === 'printed') Object.assign(options, { source: value, isPrinted: true });
        else options[key] = value;
      } else if (arg === '-v' || arg === '--version') options.isVersion = true;
      else if (!IGNORED.test(arg)) return undefined;
    }
    return list.slice(i);
  };
  if (!read(fromEnvironment.split(/\s+/).filter(Boolean), false)) return undefined;
  const rest = read(args, true);
  if (!rest) return undefined;
  if (options.source === undefined) options.script = rest.shift();
  return { ...options, args: rest };
}
