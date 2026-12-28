import { join } from 'node:path';
import { buildExtension } from './extension.mjs';

const [sources, out] = process.argv.slice(2);

await buildExtension({
  source: join(sources, 'extensions/github-authentication'),
  out: join(out, 'github-authentication'),
  programs: { extension: 'extension.ts' },
  copied: { images: 'images' },
  manifest: { main: undefined, browser: './dist/extension' },
  isWeb: true,
});
await buildExtension({
  source: join(sources, 'extensions/github'),
  out: join(out, 'github'),
  programs: { extension: 'extension.ts' },
  copied: { images: 'images', 'markdown.css': 'markdown.css' },
  manifest: { main: './dist/extension', type: undefined },
});
