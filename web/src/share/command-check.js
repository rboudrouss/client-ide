const HARMLESS = new Set(['cat', 'echo', 'head', 'ls', 'pwd', 'tail', 'wc']);
const READING = new Set(['cat', 'head', 'tail']);
const PLAIN = /^[\w ./,:=@%+-]*$/;
const OPTION = /^(-\w+|--[\w-]+(=[\w.-]+)?)$/;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const UNPRINTABLE = /[\0-\x08\x0b-\x1f\x7f-\x9f]/;

const MAKEFILES = ['GNUmakefile', 'makefile', 'Makefile'];
const BY_FILE = {
  make: MAKEFILES, gmake: MAKEFILES, ninja: ['build.ninja'], cmake: ['CMakeLists.txt'], meson: ['meson.build'], just: ['justfile', 'Justfile'],
  npm: ['package.json'], npx: ['package.json'], pnpm: ['package.json'], yarn: ['package.json'], bun: ['package.json'],
  cargo: ['Cargo.toml', 'build.rs'], dune: ['dune', 'dune-project'], mvn: ['pom.xml'], gradle: ['build.gradle', 'build.gradle.kts'], bundle: ['Gemfile'], rake: ['Rakefile'],
};
const NETWORK = new Set(['curl', 'wget', 'nc', 'ssh', 'scp', 'sftp', 'ftp', 'telnet', 'rsync', 'socat']);
const ACCOUNT = new Set(['git', 'gh', 'hub', 'ssh-add', 'gpg']);
const ALARMING = [
  [/askpass|vscode_git|credential|\.netrc|\.ssh\b|id_(rsa|ed25519)|gh[opsu]_|(github|gh|git|access|auth)_?token/i, 'handles sign-ins'],
  [/\b(curl|wget|netcat|nc|ssh|socat)\s|\bfetch\(|XMLHttpRequest|urlopen|\burllib\b|\brequests\.|net\/http|https?\.(get|request)\(|socket\b/, 'uses the network'],
  [/\bgit\s+(push|remote|config|credential)|api\.github\.com/, 'uses Git or GitHub'],
  [/\beval\b|base64|fromCharCode|\\x[0-9a-f]{2}\\x|\bexec\(/i, 'runs or hides code'],
  [/\b(sudo|doas)\b|\brm\s+-\w*[rf]/, 'changes or deletes files'],
];
const MOST_SHOWN = 6;
const LONGEST_LINE = 100;

const shorten = (line) => (line.length > LONGEST_LINE ? `${line.slice(0, LONGEST_LINE)}…` : line);
const isInside = (path) => !path.startsWith('/') && !path.split('/').includes('..');
const basename = (path) => path.split('/').at(-1);

function doubtAbout([name, ...args], files) {
  if (!HARMLESS.has(name)) return `${name} can do anything.`;
  const paths = args.filter((arg) => !arg.startsWith('-'));
  if (args.some((arg) => arg.startsWith('-') && !OPTION.test(arg)) || (name !== 'echo' && !paths.every(isInside))) return `${name} is given more than files of the project.`;
  const unreadable = READING.has(name) && paths.find((path) => !files.has(path.replace(/^\.\//, '')) || UNPRINTABLE.test(files.get(path.replace(/^\.\//, ''))));
  return unreadable && `${unreadable} is not a plain text of the project.`;
}

const wordsOf = (command) => command.split(/[^\w./+-]+/).filter(Boolean);

function readFrom(command, files) {
  const words = wordsOf(command);
  const named = words.flatMap((word) => [word.replace(/^\.\//, ''), ...BY_FILE[basename(word)] ?? []]);
  return [...new Set(named)].filter((path) => files.has(path));
}

function alarmingLines(files, first) {
  const ordered = [...first, ...[...files.keys()].filter((path) => !first.includes(path))];
  return ordered.flatMap((path) => files.get(path).split('\n').flatMap((line, i) => {
    const reasons = ALARMING.filter(([pattern]) => pattern.test(line)).map(([, reason]) => reason);
    return reasons.length ? [`${path}:${i + 1} ${reasons.join(', ')}: ${shorten(line.trim())}`] : [];
  }));
}

export function doubtsAbout(command, contents) {
  const files = new Map(contents.map(({ path, content }) => [path, new TextDecoder().decode(content)]));
  if (HIDDEN.test(command)) return ['It contains invisible characters.'];
  const parts = command.split('&&').map((part) => part.trim());
  if (parts.every((part) => PLAIN.test(part) && part && !doubtAbout(part.split(/ +/), files))) return [];

  const words = new Set(wordsOf(command).map(basename));
  const run = readFrom(command, files);
  const alarming = alarmingLines(files, run);
  const hidden = alarming.length - MOST_SHOWN;
  return [
    ...run.length ? [`It runs or reads ${run.join(', ')}, which came with the link.`] : [],
    ...[...words].some((word) => NETWORK.has(word)) ? ['It uses the network.'] : [],
    ...[...words].some((word) => ACCOUNT.has(word)) ? ['It uses Git or your keys.'] : [],
    ...!run.length ? ['What it does cannot be known in advance.'] : [],
    ...alarming.length ? ['', 'Worth reading first:', ...alarming.slice(0, MOST_SHOWN), ...hidden > 0 ? [`and ${hidden} more`] : []] : [],
  ];
}
