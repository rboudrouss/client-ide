import { dirname, extname, join, relative } from '@jspm/core/nodelibs/path';

const quoted = (text) => (/^[\w./+@-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);
const started = (path) => quoted(path.includes('/') ? path : `./${path}`);
const from = (directory, command) => (directory === '.' ? command : `(cd ${quoted(directory)} && ${command})`);
const defines = (makefile, target) => makefile?.split('\n').some((line) => line.startsWith(`${target}:`));

const SYSTEM_LIBRARIES = [
  [/^\s*#\s*include\s*<raylib\.h>/m, '-lraylib -lm'],
  [/^\s*#\s*include\s*<SDL3\//m, '-lSDL3'],
  [/^\s*#\s*include\s*<SDL2\//m, '-lSDL2'],
  [/^\s*#\s*include\s*<gtk\/gtk\.h>/m, '$(pkg-config --cflags --libs gtk4)'],
  [/^\s*#\s*include\s*<Q\w+>/m, '-fPIC $(pkg-config --cflags --libs Qt6Widgets)'],
];
const STANDARD_LIBRARIES = [
  [/^\s*#\s*include\s*<(math\.h|cmath|complex\.h)>/m, '-lm'],
  [/^\s*#\s*include\s*<(pthread\.h|thread)>/m, '-pthread'],
];
const optionsFor = (libraries, text) => libraries.filter(([included]) => included.test(text)).map(([, options]) => ` ${options}`).join('');

const compiled = (compiler) => async ({ file, base, name, directory, text, read, toWebAssembly }) => {
  const system = optionsFor(SYSTEM_LIBRARIES, text);
  const prefix = toWebAssembly && !system ? 'wasm-' : '';
  if (defines(await read(directory, 'Makefile'), name)) {
    return from(directory, `make ${prefix && 'CC=wasm-cc CXX=wasm-c++ '}${quoted(name)} && ${started(name)}`);
  }
  return `${prefix}${compiler} ${quoted(file)} -o ${quoted(base)}${system}${optionsFor(STANDARD_LIBRARIES, text)} && ${started(base)}`;
};
const interpreted = (interpreter) => ({ file }) => `${interpreter} ${quoted(file)}`;
const inProject = (marker, command, otherwise) => async (source) => {
  const root = await source.above(marker);
  return root === undefined ? otherwise(source) : from(root, command);
};

const TESTED = /^\s*(async\s+)?def test_|^class Test/m;
const STARTS_ITSELF = /\b(uvicorn|app|application|server)\.run\(|\b(unittest|pytest)\.main\(/;

function pythonArguments({ file, name, text }) {
  const path = quoted(file);
  if (name === 'manage') return `${path} runserver`;
  if (/^\s*import streamlit\b/m.test(text)) return `-m streamlit run ${path}`;
  if (STARTS_ITSELF.test(text)) return path;
  if (/=\s*(fastapi\.)?FastAPI\(/.test(text)) return `-m fastapi dev ${path}`;
  if (/=\s*(flask\.)?Flask\(/.test(text)) return `-m flask --app ${path} run --debug`;
  if (/^test_|_test$/.test(name) && TESTED.test(text)) return `-m ${/^\s*(from|import) unittest\b/m.test(text) ? 'unittest' : 'pytest'} ${path}`;
  return path;
}

async function python(source) {
  const root = await source.above('.venv/pyvenv.cfg');
  return `${root === undefined ? 'python' : started(`${root}/.venv/bin/python`)} ${pythonArguments(source)}`;
}

async function go({ file, directory, above }) {
  return await above('go.mod') === undefined ? `go run ${quoted(file)}` : from(directory, 'go run .');
}

async function ocaml({ file, directory, name, above, read }) {
  if (await read(directory, 'dune') === undefined) return `ocaml ${quoted(file)}`;
  const root = await above('dune-project') ?? directory;
  return from(root, `dune exec ${started(join(relative(root, directory), `${name}.exe`))}`);
}

const PHP_PAGE = /<!doctype html|<html\b|\$_(COOKIE|FILES|GET|POST|REQUEST|SESSION)\b/i;

function phpArguments({ path, name, text, isLaravel }) {
  if (/Test$/.test(name) && /\bTestCase\b/.test(text)) return `${isLaravel ? 'artisan test' : 'vendor/bin/phpunit'} ${quoted(path)}`;
  if (isLaravel) return 'artisan serve';
  if (name === 'index') return `-S localhost:8000 -t ${quoted(dirname(path))}`;
  return `${PHP_PAGE.test(text) ? '-S localhost:8000 ' : ''}${quoted(path)}`;
}

async function php(source) {
  const root = await source.above('composer.json') ?? '.';
  const [composer, loader, artisan] = await Promise.all(['composer.json', 'vendor/autoload.php', 'artisan'].map((name) => source.read(root, name)));
  const command = `php85 ${phpArguments({ ...source, path: relative(root, source.file), isLaravel: artisan !== undefined })}`;
  return from(root, composer !== undefined && loader === undefined ? `composer install && ${command}` : command);
}

function rubyCommand({ path, name, text, isRails, hasGemfile }) {
  const bundled = hasGemfile ? 'bundle exec ' : '';
  if (/_spec$/.test(name)) return `${bundled}rspec ${path}`;
  if (/^test_|_test$/.test(name) && /\bTest(Case)?\b|\bdescribe\b/.test(text)) return isRails ? `bin/rails test ${path}` : `${bundled}ruby -Ilib -Itest ${path}`;
  if (isRails) return 'bin/rails server';
  return `${bundled}${/\.ru$/.test(path) ? 'rackup' : 'ruby'} ${path}`;
}

async function ruby(source) {
  const root = await source.above('Gemfile');
  const rails = root === undefined ? undefined : await source.read(root, 'bin/rails');
  const command = rubyCommand({ ...source, path: quoted(relative(root ?? '.', source.file)), isRails: rails !== undefined, hasGemfile: root !== undefined });
  return root === undefined ? command : from(root, `(bundle check > /dev/null || bundle install) && ${command}`);
}

const IN_BROWSER = /\b(document|window)\.|\bfrom\s+['"][^'"]+\.(vue|svelte|jsx|tsx|css)['"]/;
const INSTALLED = ['.package-lock.json', '.modules.yaml', '.yarn-state.yml', '.yarn-integrity'];

function parsed(json) {
  try {
    return JSON.parse(json);
  } catch {
    return {};
  }
}

async function npmProject({ above, read }) {
  const root = await above('package.json');
  if (root === undefined) return {};
  const { scripts = {}, dependencies, devDependencies } = parsed(await read(root, 'package.json'));
  const isInstalled = !Object.keys({ ...dependencies, ...devDependencies }).length
    || (await Promise.all(INSTALLED.map((name) => read(root, `node_modules/${name}`)))).some((text) => text !== undefined);
  return { root, script: ['dev', 'start'].find((name) => name in scripts), isInstalled };
}

async function inBrowser(source) {
  const { root, script, isInstalled } = await npmProject(source);
  return script && from(root, `${isInstalled ? '' : 'npm install && '}npm run ${script}`);
}

async function node(source) {
  if (IN_BROWSER.test(source.text)) {
    const command = await inBrowser(source);
    if (command) return command;
  }
  const { root, isInstalled = true } = await npmProject(source);
  return `${isInstalled ? '' : `${from(root, 'npm install')} && `}node ${quoted(source.file)}`;
}

const PROGRAMS = {
  adb: ({ file, name }) => `gnatmake ${quoted(file)} && ${started(name)}`,
  astro: inBrowser,
  awk: interpreted('gawk -f'),
  c: compiled('cc'),
  cc: compiled('c++'),
  clj: interpreted('clojure -M'),
  cob: ({ file, base }) => `cobc -x ${quoted(file)} -o ${quoted(base)} && ${started(base)}`,
  cpp: compiled('c++'),
  cr: interpreted('crystal run'),
  cs: ({ file, base }) => `mcs ${quoted(file)} -out:${quoted(`${base}.exe`)} && mono ${quoted(`${base}.exe`)}`,
  d: interpreted('ldc2 -run'),
  dot: ({ file, base }) => `dot -Tsvg ${quoted(file)} -o ${quoted(`${base}.svg`)}`,
  erl: interpreted('escript'),
  exs: interpreted('elixir'),
  f90: ({ file, base }) => `gfortran ${quoted(file)} -o ${quoted(base)} && ${started(base)}`,
  fish: interpreted('fish'),
  gleam: inProject('gleam.toml', 'gleam run', interpreted('gleam run')),
  go,
  gp: ({ file }) => `gp -q ${quoted(file)} < /dev/null`,
  ha: interpreted('LD=/usr/bin/ld hare run'),
  hs: interpreted('runghc'),
  html: inBrowser,
  idr: interpreted('idris2 --exec main'),
  janet: interpreted('janet'),
  java: interpreted('java'),
  js: node,
  jsx: inBrowser,
  lisp: interpreted('sbcl --script'),
  lua: ({ file, directory, name, text }) => (name === 'main' && /\blove\./.test(text) ? `love ${quoted(directory)}` : `lua5.4 ${quoted(file)}`),
  m: interpreted('octave-cli'),
  mjs: node,
  ml: ocaml,
  nim: interpreted('nim r'),
  nix: ({ directory }) => from(directory, 'nix run'),
  php,
  pl: interpreted('perl'),
  py: python,
  r: interpreted('Rscript'),
  raku: interpreted('raku'),
  rb: ruby,
  rkt: interpreted('racket'),
  rs: inProject('Cargo.toml', 'cargo run', (source) => compiled('rustc')({ ...source, toWebAssembly: false })),
  scm: interpreted('guile'),
  sh: interpreted('sh'),
  sml: interpreted('poly --script'),
  sql: ({ file }) => `sqlite3 < ${quoted(file)}`,
  sv: ({ file, base }) => `iverilog -g2012 -o ${quoted(`${base}.vvp`)} ${quoted(file)} && vvp ${quoted(`${base}.vvp`)}`,
  tcl: interpreted('tclsh'),
  svelte: inBrowser,
  ts: node,
  tsx: inBrowser,
  typ: interpreted('typst compile'),
  v: ({ file, text }) => (/^\s*(module|`timescale)\b/m.test(text) ? PROGRAMS.sv : interpreted('rocq compile'))({ file, base: file.slice(0, -'.v'.length) }),
  vala: interpreted('vala'),
  vue: inBrowser,
  zig: interpreted('zig run'),
};
const SAME = { bash: 'sh', cbl: 'cob', cjs: 'js', cxx: 'cpp', ex: 'exs', f: 'f90', f95: 'f90', gv: 'dot', mts: 'ts', cts: 'ts', ru: 'rb', ss: 'scm' };

const languageOf = (path) => {
  const extension = extname(path).slice(1).toLowerCase();
  return SAME[extension] ?? extension;
};

export const RUNNABLE = [...Object.keys(PROGRAMS), ...Object.keys(SAME)].filter((extension) => languageOf(`a.${extension}`) in PROGRAMS);

export async function commandFor(file, text, readFile, { toWebAssembly = false } = {}) {
  const directory = dirname(file);
  const base = file.slice(0, -extname(file).length);
  const read = (parent, name) => readFile(parent === '.' ? name : `${parent}/${name}`).catch(() => undefined);
  const above = async (marker) => {
    for (let parent = directory; ; parent = dirname(parent)) {
      if (await read(parent, marker) !== undefined) return parent;
      if (parent === '.') return undefined;
    }
  };
  return PROGRAMS[languageOf(file)]({ file, text, directory, base, name: base.slice(base.lastIndexOf('/') + 1), read, above, toWebAssembly });
}

const BUNDLED = /<script[^>]*\ssrc=["'](\/src\/|[^"']+\.(jsx|tsx?|mts)["'])/;
export const isBundled = (text) => BUNDLED.test(text);

export function programOf(command) {
  const words = command.replace(/^\(cd \S+ && /, '').replace(/^\(/, '').split(' ');
  return words.find((word) => !word.includes('='));
}

const MODULES = { fastapi: 'fastapi_cli' };
export function moduleOf(command) {
  const [, module] = / -m (\w+) /.exec(command) ?? [];
  return MODULES[module] ?? module;
}

export const isRunnable = (file) => languageOf(file) in PROGRAMS;
export const areAlike = (one, other) => languageOf(one) === languageOf(other);
