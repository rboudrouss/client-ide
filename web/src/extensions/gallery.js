import { FileAccess } from '@codingame/monaco-vscode-api/vscode/vs/base/common/network';
import { WebExtensionsScannerService } from '@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/services/extensionManagement/browser/webExtensionsScannerService';
import { ExtensionManifestPropertiesService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensionManifestPropertiesService';
import { ExtensionManagementService } from '@codingame/monaco-vscode-extension-gallery-service-override/vscode/vs/workbench/services/extensionManagement/common/extensionManagementService';
import { WebExtensionManagementService } from '@codingame/monaco-vscode-extension-gallery-service-override/vscode/vs/workbench/services/extensionManagement/common/webExtensionManagementService';
import { WebWorkerExtensionHost } from '@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/services/extensions/browser/webWorkerExtensionHost';
import { Uri } from 'vscode';
import { installLanguagesOf } from '../languages/extensions.js';
import { APPLICATION, archivePath, BUILT_IN_EXTENSIONS, EXTENSIONS, EXTENSIONS_CACHE, EXTENSIONS_DATA, inMachine } from './paths.js';
import { chooseVersionsForMachine, MACHINE_PLATFORM } from './versions.js';

const OPEN_VSX = 'https://open-vsx.org/vscode';

export const GALLERY = {
  serviceUrl: `${OPEN_VSX}/gallery`,
  itemUrl: `${OPEN_VSX}/item`,
  resourceUrlTemplate: `${OPEN_VSX}/unpkg/{publisher}/{name}/{version}/{path}`,
  extensionUrlTemplate: `${OPEN_VSX}/gallery/{publisher}/{name}/latest`,
  controlUrl: '',
  nlsBaseUrl: '',
  publisherUrl: '',
};

const UNPACK = `
  set -e
  [ ! -d "$1" ] || exit 0
  rm -rf "$1.new"
  mkdir -p "$1.new"
  cat > "$1.vsix"
  unzip -q -o "$1.vsix" 'extension/*' -d "$1.new"
  rm "$1.vsix"
  find "$1.new" -type f ! -name '*.*' -exec chmod +x {} +
  mv "$1.new/extension" "$1"
  rmdir "$1.new"
`;

async function download({ assets }) {
  for (const uri of [assets.download.uri, assets.download.fallbackUri]) {
    const response = await fetch(uri).catch(() => undefined);
    if (response?.ok) return response.blob();
  }
  throw new Error('the extension could not be downloaded');
}

const runIn = async (vm, script, directory, input) => {
  const { exitCode, stderr } = await vm.exec('sh', ['-c', script, 'sh', `${EXTENSIONS}/${directory}`], { input });
  if (exitCode !== 0) throw new Error(stderr);
};

export async function restoreExtensions(vm) {
  const cache = await caches.open(EXTENSIONS_CACHE);
  const archives = (await cache.keys()).filter(({ url }) => url.endsWith('.vsix'));
  if (!archives.length) return vm;
  const { stdout } = await vm.exec('ls', [EXTENSIONS]);
  const present = new Set(stdout.split('\n'));
  await Promise.all(archives.map(async (request) => {
    const directory = decodeURIComponent(request.url).split('/').at(-1).replace(/\.vsix$/, '');
    if (present.has(directory)) return;
    const archive = await cache.match(request);
    await runIn(vm, UNPACK, directory, new Uint8Array(await archive.arrayBuffer())).catch((error) => console.error(`${directory} could not be unpacked: ${error.message}`));
  }));
  return vm;
}

export function installExtensionsInMachine(machine) {
  const run = async (...args) => runIn(await machine, ...args);

  chooseVersionsForMachine();
  ExtensionManifestPropertiesService.prototype.getExtensionKind = () => ['web'];
  ExtensionManagementService.prototype.checkInstallingExtensionOnWeb = async () => {};
  WebExtensionManagementService.prototype.getTargetPlatform = async () => MACHINE_PLATFORM;

  const { _createExtHostInitData: createInitData } = WebWorkerExtensionHost.prototype;
  WebWorkerExtensionHost.prototype._createExtHostInitData = async function createInitDataInMachine() {
    const { environment, extensions, ...data } = await createInitData.call(this);
    return {
      ...data,
      extensions: { ...extensions, allExtensions: inMachine(extensions.allExtensions, Uri.file) },
      logsLocation: Uri.file(`${EXTENSIONS_DATA}/logs`),
      environment: { ...environment, appRoot: Uri.file(APPLICATION), globalStorageHome: Uri.file(`${EXTENSIONS_DATA}/globalStorage`), workspaceStorageHome: Uri.file(`${EXTENSIONS_DATA}/workspaceStorage`) },
    };
  };

  const { uriToBrowserUri } = FileAccess;
  FileAccess.uriToBrowserUri = (uri) => {
    const served = uri.scheme === 'file' && [[EXTENSIONS, EXTENSIONS], [BUILT_IN_EXTENSIONS, '/extensions']].find(([directory]) => uri.path.startsWith(`${directory}/`));
    return served ? Uri.parse(window.location.origin).with({ path: uri.path.replace(...served) }) : uriToBrowserUri.call(FileAccess, uri);
  };

  const scanner = WebExtensionsScannerService.prototype;
  scanner.toWebExtensionFromGallery = async function toWebExtensionFromGallery(extension, metadata) {
    const directory = `${extension.identifier.id.toLowerCase()}-${extension.version}`;
    const archive = await download(extension);
    const cache = await caches.open(EXTENSIONS_CACHE);
    await cache.put(archivePath(directory), new Response(archive));
    const location = Uri.parse(`${window.location.origin}${EXTENSIONS}/${directory}`);
    const [readme, changelog] = [extension.assets.readme, extension.assets.changelog].map((asset) => asset && Uri.parse(asset.uri));
    const installed = await this.toWebExtension(location, extension.identifier, undefined, undefined, undefined, readme, changelog, metadata);
    await run(UNPACK, directory, new Uint8Array(await archive.arrayBuffer()));
    await installLanguagesOf(installed.manifest, await machine);
    return installed;
  };

  const { removeExtension } = scanner;
  scanner.removeExtension = async function removeInstalledExtension(extension, ...rest) {
    await removeExtension.call(this, extension, ...rest);
    const directory = extension.location.path.split('/').at(-1);
    const cache = await caches.open(EXTENSIONS_CACHE);
    if (await cache.delete(archivePath(directory))) await run('rm -rf "$1"', directory);
  };
}
