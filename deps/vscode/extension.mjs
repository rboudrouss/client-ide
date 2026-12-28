import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, parse } from 'node:path';
import { build } from 'esbuild';

const REPLACED = join(import.meta.dirname, 'replaced');

export async function buildExtension({ source, out, programs, copied, manifest: changes }) {
  await build({
    entryPoints: Object.fromEntries(Object.entries(programs).map(([name, path]) => [name, join(source, 'src', path)])),
    outdir: join(out, 'dist'),
    bundle: true,
    minify: true,
    platform: 'node',
    mainFields: ['module', 'main'],
    format: 'cjs',
    target: 'esnext',
    external: ['vscode', 'supports-color'],
    alias: Object.fromEntries(readdirSync(REPLACED).map((file) => [parse(file).name.replaceAll('+', '/'), join(REPLACED, file)])),
    nodePaths: [join(import.meta.dirname, '../../node_modules')],
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },
  });
  for (const [from, to] of Object.entries({ 'package.nls.json': 'package.nls.json', ...copied })) cpSync(join(source, from), join(out, to), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(source, 'package.json')));
  writeFileSync(join(out, 'package.json'), JSON.stringify({ ...manifest, ...changes }));
}
