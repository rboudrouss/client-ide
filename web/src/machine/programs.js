import { programs } from 'virtual:machine-files';
import { addressIn } from '../../../vm/stub.mjs';
import { repeated } from '../network/persistent-fetch.js';
import { siteAddress } from './delivered.js';

const USED_BY = {
  c: ['llvm', 'clangd', 'make'],
  go: ['go', 'compile', 'link', 'gopls'],
  ocaml: ['ocamlopt.opt', 'ocamlc.opt', 'dune', 'ocamldep.opt', 'ocamllsp'],
  python: ['python3'],
  rust: ['rustc', 'rust-analyzer'],
};
const LANGUAGES = { c: 'c', cc: 'c', cpp: 'c', cxx: 'c', h: 'c', hpp: 'c', go: 'go', ml: 'ocaml', mli: 'ocaml', py: 'python', rs: 'rust' };
const FROM_CACHE = { cache: 'only-if-cached', mode: 'same-origin' };

const modules = new Map();

function moduleAt(address, options) {
  if (!modules.has(address)) {
    const module = WebAssembly.compileStreaming(fetch(siteAddress(address), options));
    modules.set(address, module);
    module.catch(() => modules.delete(address));
  }
  return modules.get(address);
}

export function compile(file) {
  const address = addressIn(file);
  return address && repeated(() => moduleAt(address));
}

const programsFor = (paths) => ['busybox-wasm', ...[...new Set(paths.map((path) => LANGUAGES[path.slice(path.lastIndexOf('.') + 1)]))].flatMap((language) => USED_BY[language] ?? [])];

async function prepare(paths, options) {
  for (const name of programsFor(paths)) await moduleAt(programs[name], options).catch(() => {});
}

export const prepareFor = (paths) => prepare(paths);
export const prepareDownloaded = (paths) => prepare(paths, FROM_CACHE);
