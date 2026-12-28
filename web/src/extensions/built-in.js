import { ExtensionHostKind, registerExtension } from '@codingame/monaco-vscode-api/extensions';
import { CommandsRegistry } from '@codingame/monaco-vscode-api/vscode/vs/platform/commands/common/commands';
import { MemoryFs } from 'unkernel/web';
import extensions from 'virtual:machine-extensions';
import { BUILT_IN_EXTENSIONS } from './paths.js';

const addressOf = (name, file) => new URL(`/extensions/${name}/${file}`, window.location.origin).href;

for (const { name, manifest, files } of extensions) {
  const { registerFileUrl } = registerExtension(manifest, ExtensionHostKind.LocalWebWorker, { path: `${BUILT_IN_EXTENSIONS}/${name}`, system: true });
  for (const file of files) registerFileUrl(file, addressOf(name, file));
}

export async function builtInExtensionFiles() {
  const fs = new MemoryFs();
  await Promise.all(extensions.flatMap(({ name, files }) => files.map(async (file) => {
    const response = await fetch(addressOf(name, file));
    if (!response.ok) throw new Error(`${response.url}: ${response.status}`);
    const path = `/${name}/${file}`;
    fs.mkdirp(path.slice(0, path.lastIndexOf('/')));
    fs.writeFile(path, new Uint8Array(await response.arrayBuffer()), { mode: file.endsWith('.sh') ? 0o755 : 0o644 });
  })));
  return fs;
}

CommandsRegistry.registerCommand('_aiEdits.clearAiContributions', () => {});
