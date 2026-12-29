import { FileAccess } from '@codingame/monaco-vscode-api/vscode/vs/base/common/network';
import { WebExtensionsScannerService } from '@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/services/extensionManagement/browser/webExtensionsScannerService';
import { ExtensionManifestPropertiesService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/extensions/common/extensionManifestPropertiesService';
import { ExtensionManagementService } from '@codingame/monaco-vscode-extension-gallery-service-override/vscode/vs/workbench/services/extensionManagement/common/extensionManagementService';
import { WebExtensionManagementService } from '@codingame/monaco-vscode-extension-gallery-service-override/vscode/vs/workbench/services/extensionManagement/common/webExtensionManagementService';
import { WebWorkerExtensionHost } from '@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/services/extensions/browser/webWorkerExtensionHost';
import { basename } from '@jspm/core/nodelibs/path';
import { Uri } from 'vscode';
import { installLanguagesOf } from '../languages/extensions.js';
import { LIVE_SESSION } from '../live/address.js';
import { fetchPersistently } from '../network/persistent-fetch.js';
import { tarStream } from '../tar.js';
import { ZipArchive } from '../zip.js';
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
  if [ -d "$1" ]; then exec cat > /dev/null; fi
  rm -rf "$1.new"
  mkdir -p "$1.new"
  tar -x -C "$1.new"
  mv "$1.new" "$1"
`;

async function download({ assets }) {
  for (const uri of [assets.download.uri, assets.download.fallbackUri]) {
    const response = await fetchPersistently(uri, { method: 'GET', headers: new Headers() }).catch(() => undefined);
    if (response?.ok) return response.bytes();
  }
  throw new Error('the extension could not be downloaded');
}

async function* unpacked(archive) {
  const zip = await ZipArchive.open(archive);
  for await (const { path, mode, content } of zip.files('extension/')) yield { path, mode: 0o644 | (basename(path).includes('.') ? mode : 0o755), content };
}

async function unpack(vm, directory, archive) {
  const { stdin, stdout, stderr, ended } = await vm.spawn('sh', ['-c', UNPACK, 'sh', `${EXTENSIONS}/${directory}`], { pty: false });
  stdout.cancel();
  const [errors] = await Promise.all([new Response(stderr).text(), tarStream(unpacked(archive)).pipeTo(stdin).catch(() => {})]);
  const { code } = await ended;
  if (code !== 0) throw new Error(`${directory} could not be unpacked: ${errors}`);
}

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
    await unpack(vm, directory, await archive.bytes()).catch((error) => console.error(error.message));
  }));
  return vm;
}

export function installExtensionsInMachine(machine) {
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
    const vm = await machine;
    await Promise.all([unpack(vm, directory, archive), installLanguagesOf(installed.manifest, vm)]);
    return installed;
  };

  if (LIVE_SESSION) {
    const { scanUserExtensions } = scanner;
    scanner.scanUserExtensions = async function scanExtensionsOfHost(...args) {
      const [extensions, { files }] = await Promise.all([scanUserExtensions.apply(this, args), machine]);
      const present = new Set((await files.readdir(EXTENSIONS).catch(() => [])).map(({ name }) => name));
      return extensions.filter(({ location }) => present.has(basename(location.path)));
    };
  }

  const { removeExtension } = scanner;
  scanner.removeExtension = async function removeInstalledExtension(extension, ...rest) {
    await removeExtension.call(this, extension, ...rest);
    const directory = extension.location.path.split('/').at(-1);
    const cache = await caches.open(EXTENSIONS_CACHE);
    if (await cache.delete(archivePath(directory))) await (await machine).exec('rm', ['-rf', `${EXTENSIONS}/${directory}`]);
  };
}
