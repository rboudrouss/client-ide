const failure = (code, message) => Object.assign(new TypeError(message), { code });
const shown = (name, { short }) => `${short ? `-${short}, ` : ''}--${name}`;

export function parseArgs({ args, options = {}, strict = true, allowPositionals = !strict, allowNegative = false, tokens: givesTokens = false }) {
  const values = Object.create(null);
  const positionals = [];
  const tokens = [];
  const byShort = (letter) => Object.keys(options).find((name) => options[name].short === letter) ?? letter;
  const isValued = (name) => options[name]?.type === 'string';
  const store = (name, value) => {
    if (name === '__proto__') return;
    if (options[name]?.multiple) (values[name] ??= []).push(value);
    else values[name] = value;
  };

  function take({ name, rawName, value, index, inlineValue }) {
    const isNegated = allowNegative && name.startsWith('no-') && !(name in options) && value === undefined;
    const known = isNegated ? name.slice('no-'.length) : name;
    tokens.push({ kind: 'option', name: known, rawName, index, value, inlineValue });
    if (strict) {
      if (!Object.hasOwn(options, known)) throw failure('ERR_PARSE_ARGS_UNKNOWN_OPTION', `Unknown option '${rawName}'${allowPositionals ? `. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- ${JSON.stringify(rawName)}` : ''}`);
      if (isValued(known) && typeof value !== 'string') throw failure('ERR_PARSE_ARGS_INVALID_OPTION_VALUE', `Option '${shown(known, options[known])} <value>' argument missing`);
      if (!isValued(known) && value !== undefined) throw failure('ERR_PARSE_ARGS_INVALID_OPTION_VALUE', `Option '${shown(known, options[known])}' does not take an argument`);
      if (inlineValue === false && value.startsWith('-') && value.length > 1) throw failure('ERR_PARSE_ARGS_INVALID_OPTION_VALUE', `Option '${rawName}' argument is ambiguous.\nDid you forget to specify the option argument for '${rawName}'?\nTo specify an option argument starting with a dash use '${rawName.startsWith('--') ? `${rawName}=-XYZ` : `--${known}=-XYZ' or '${rawName}-XYZ`}'.`);
    }
    store(known, value ?? !isNegated);
  }

  const following = (name, i) => (isValued(name) && args[i + 1] !== undefined ? { value: args[i + 1], inlineValue: false } : {});
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      tokens.push({ kind: 'option-terminator', index: i });
      args.slice(i + 1).forEach((value, j) => tokens.push({ kind: 'positional', index: i + 1 + j, value }));
      break;
    }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=', 3);
      const name = arg.slice(2, equals < 0 ? undefined : equals);
      const given = equals < 0 ? following(name, i) : { value: arg.slice(equals + 1), inlineValue: true };
      take({ name, rawName: `--${name}`, index: i, ...given });
      if (given.inlineValue === false) i++;
    } else if (arg.startsWith('-') && arg.length > 1) {
      for (let at = 1; at < arg.length; at++) {
        const name = byShort(arg[at]);
        const isLast = at === arg.length - 1;
        const given = isValued(name) && !isLast ? { value: arg.slice(at + 1), inlineValue: true } : isLast ? following(name, i) : {};
        take({ name, rawName: `-${arg[at]}`, index: i, ...given });
        if (given.inlineValue) break;
        if (given.inlineValue === false) i++;
      }
    } else tokens.push({ kind: 'positional', index: i, value: arg });
  }
  for (const { kind, value } of tokens) {
    if (kind !== 'positional') continue;
    if (!allowPositionals) throw failure('ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL', `Unexpected argument '${value}'. This command does not take positional arguments`);
    positionals.push(value);
  }
  for (const [name, { default: value }] of Object.entries(options)) if (value !== undefined && !Object.hasOwn(values, name)) values[name] = value;
  return { values, positionals, ...givesTokens && { tokens } };
}
