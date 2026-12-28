import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';

const { setAsDefaultApi } = registerExtension(
  { name: 'client-ide', publisher: 'client-ide', displayName: 'client-ide', version: '1.0.0', engines: { vscode: '*' } },
  ExtensionHostKind.LocalProcess,
  { system: true },
);
export { setAsDefaultApi };
