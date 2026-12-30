import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';
import { NIX_CONTRIBUTIONS } from './nix/contributions.js';

const problemMatchers = [
  {
    name: 'gcc',
    label: 'gcc and clang',
    owner: 'cpp',
    source: 'gcc',
    fileLocation: ['autoDetect', '${workspaceFolder}'],
    pattern: { regexp: '^(.*?):(\\d+):(\\d*):?\\s+(?:fatal\\s+)?(warning|error):\\s+(.*)$', file: 1, line: 2, column: 3, severity: 4, message: 5 },
  },
];

const configuration = {
  title: 'Run File',
  properties: {
    'run.toWebAssembly': {
      type: 'boolean',
      default: false,
      markdownDescription: 'Compile the C and C++ files that Run File starts with `wasm-cc` and `wasm-c++`: the browser runs them several times faster, as programs of 32 bits, where a `long` and a pointer have 4 bytes, and without `fork`.',
    },
  },
};

const { setAsDefaultApi } = registerExtension(
  { name: 'client-ide', publisher: 'client-ide', displayName: 'client-ide', version: '1.0.0', engines: { vscode: '*' }, contributes: { ...NIX_CONTRIBUTIONS, configuration, problemMatchers } },
  ExtensionHostKind.LocalProcess,
  { system: true },
);
export { setAsDefaultApi };
