import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';
import { CommandsRegistry } from '@codingame/monaco-vscode-api/vscode/vs/platform/commands/common/commands';
import { extensions } from 'virtual:machine-files';
import { siteAddress } from '../machine/delivered.js';
import { BUILT_IN_EXTENSIONS } from './paths.js';

for (const { name, manifest, files } of extensions) {
  const { registerFileUrl } = registerExtension(manifest, ExtensionHostKind.LocalWebWorker, { path: `${BUILT_IN_EXTENSIONS}/${name}`, system: true });
  for (const file of files) registerFileUrl(file, siteAddress(`extensions/${name}/${file}`));
}

CommandsRegistry.registerCommand('_aiEdits.clearAiContributions', () => {});
