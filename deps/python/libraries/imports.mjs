import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe } from '../../../web/src/machine/dynamic-linker.js';

const LINKER = new Set(['memory', '__indirect_function_table', '__stack_pointer', '__memory_base', '__table_base']);

const [directory] = process.argv.slice(2);
const libraries = globSync('**/*.so', { cwd: directory }).map((path) => {
  const module = new WebAssembly.Module(readFileSync(join(directory, path)));
  const provided = WebAssembly.Module.exports(module).map(({ name }) => name);
  return { path, provided, imported: WebAssembly.Module.imports(module).map(({ name }) => name), ...describe(module) };
});
const required = new Set();
for (const { needed, imported, optional } of libraries) {
  const provided = new Set([...LINKER, ...optional, ...needed.flatMap((name) => libraries.find(({ path }) => path === name).provided)]);
  for (const name of imported) if (!provided.has(name)) required.add(name);
}
console.log([...required].sort().map((name) => `--export=${name}\n--export-if-defined=__wrap_${name}`).join('\n'));
