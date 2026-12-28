import { cpSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildExtension } from './extension.mjs';

const [sources, compiler, out] = process.argv.slice(2);
const NOT_SERVED = /^_?tsc\.js$|\.d\.ts$/;
const LIBRARY = /^lib\..*d\.ts$/;

await buildExtension({
  source: join(sources, 'extensions/typescript-language-features'),
  out: join(out, 'typescript-language-features'),
  programs: { extension: 'extension.ts' },
  copied: { media: 'media', resources: 'resources', schemas: 'schemas' },
  manifest: { main: './dist/extension', browser: undefined },
});
const bundled = join(out, 'node_modules/typescript');
cpSync(join(compiler, 'package.json'), join(bundled, 'package.json'));
for (const { name } of readdirSync(join(compiler, 'lib'), { withFileTypes: true }).filter((entry) => entry.isFile())) {
  if (LIBRARY.test(name) || !NOT_SERVED.test(name)) cpSync(join(compiler, 'lib', name), join(bundled, 'lib', name));
}
