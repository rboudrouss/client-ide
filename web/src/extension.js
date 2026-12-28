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

const { setAsDefaultApi } = registerExtension(
  { name: 'client-ide', publisher: 'client-ide', displayName: 'client-ide', version: '1.0.0', engines: { vscode: '*' }, contributes: { ...NIX_CONTRIBUTIONS, problemMatchers } },
  ExtensionHostKind.LocalProcess,
  { system: true },
);
export { setAsDefaultApi };
