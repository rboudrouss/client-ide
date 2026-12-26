import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';
import manifest from 'ocaml-platform/package.json';

const FILES = import.meta.glob('ocaml-platform/{languages,snippets,syntaxes}/*.json', { query: '?url', import: 'default', eager: true });

const { name, publisher, version, engines, contributes: { grammars, languages, snippets } } = manifest;
const { registerFileUrl } = registerExtension(
  { name, publisher, version, engines, contributes: { grammars, languages, snippets } },
  ExtensionHostKind.LocalProcess,
);
for (const [path, url] of Object.entries(FILES)) registerFileUrl(path.split('/').slice(-2).join('/'), url);
