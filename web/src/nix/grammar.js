import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';
import manifest from 'nix-ide/package.json';

const FILES = import.meta.glob(['nix-ide/dist/*.json', 'nix-ide/*.json', 'nix-ide/images/*.svg'], { query: '?url', import: 'default', eager: true });

const { name, publisher, version, engines, contributes: { grammars, languages, snippets } } = manifest;
const { registerFileUrl } = registerExtension(
  { name, publisher, version, engines, contributes: { grammars, languages, snippets } },
  ExtensionHostKind.LocalProcess,
);
for (const [path, url] of Object.entries(FILES)) registerFileUrl(path.split('/extension/').at(-1), url);
