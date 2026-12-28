import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const [sources, out] = process.argv.slice(2);
const git = join(sources, 'extensions/git');
const programs = { main: 'main.ts', 'askpass-main': 'askpass-main.ts', 'git-editor-main': 'git-editor-main.ts' };

await build({
  entryPoints: Object.fromEntries(Object.entries(programs).map(([name, source]) => [name, join(git, 'src', source)])),
  outdir: join(out, 'dist'),
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'cjs',
  target: 'esnext',
  external: ['vscode', 'supports-color'],
  alias: Object.fromEntries(['extension-telemetry', 'fs-copyfile'].map((name) => [`@vscode/${name}`, join(import.meta.dirname, `replaced/${name}.js`)])),
  nodePaths: [join(import.meta.dirname, '../../node_modules')],
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false } },
});
for (const name of readdirSync(join(git, 'src')).filter((name) => name.endsWith('.sh'))) cpSync(join(git, 'src', name), join(out, 'dist', name));
cpSync(join(git, 'resources'), join(out, 'resources'), { recursive: true });
cpSync(join(git, 'package.nls.json'), join(out, 'package.nls.json'));
const manifest = JSON.parse(readFileSync(join(git, 'package.json')));
writeFileSync(join(out, 'package.json'), JSON.stringify({ ...manifest, main: './dist/main' }));
