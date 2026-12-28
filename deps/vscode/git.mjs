import { join } from 'node:path';
import { buildExtension } from './extension.mjs';

const [sources, out] = process.argv.slice(2);

await buildExtension({
  source: join(sources, 'extensions/git'),
  out,
  programs: { main: 'main.ts', 'askpass-main': 'askpass-main.ts', 'git-editor-main': 'git-editor-main.ts' },
  copied: {
    resources: 'resources',
    ...Object.fromEntries(['askpass', 'askpass-empty', 'ssh-askpass', 'ssh-askpass-empty', 'git-editor', 'git-editor-empty'].map((name) => [`src/${name}.sh`, `dist/${name}.sh`])),
  },
  manifest: { main: './dist/main' },
});
