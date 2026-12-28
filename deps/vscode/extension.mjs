import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { build } from 'esbuild';

const REPLACED = join(import.meta.dirname, 'replaced');
const REQUIRED_LATER = /createRequire\(import\.meta\.url\)\(/;

const staticRequires = {
  name: 'static-requires',
  setup({ onLoad }) {
    onLoad({ filter: /\/src\/auth\.ts$/ }, ({ path }) => ({ contents: readFileSync(path, 'utf8').replace(REQUIRED_LATER, 'require('), loader: 'ts', resolveDir: dirname(path) }));
  },
};
const webModules = {
  name: 'web-modules',
  setup({ onResolve, resolve }) {
    onResolve({ filter: /\/node\// }, ({ path, resolveDir, kind }) => (kind === 'import-statement' ? resolve(path.replace('/node/', '/browser/'), { resolveDir, kind }) : undefined));
  },
};

export async function buildExtension({ source, out, programs, copied, manifest: changes, isWeb = false }) {
  await build({
    entryPoints: Object.fromEntries(Object.entries(programs).map(([name, path]) => [name, join(source, 'src', path)])),
    outdir: join(out, 'dist'),
    bundle: true,
    minify: true,
    platform: isWeb ? 'browser' : 'node',
    mainFields: ['module', 'main'],
    format: 'cjs',
    target: 'esnext',
    external: ['vscode', 'supports-color'],
    alias: Object.fromEntries(readdirSync(REPLACED).map((file) => [parse(file).name.replaceAll('+', '/'), join(REPLACED, file)]).concat(isWeb ? [['path', '@jspm/core/nodelibs/path']] : [])),
    plugins: [staticRequires, ...isWeb ? [webModules] : []],
    nodePaths: [join(import.meta.dirname, '../../node_modules')],
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },
  });
  for (const [from, to] of Object.entries({ 'package.nls.json': 'package.nls.json', ...copied })) cpSync(join(source, from), join(out, to), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(source, 'package.json')));
  writeFileSync(join(out, 'package.json'), JSON.stringify({ ...manifest, ...changes }));
}
