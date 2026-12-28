import './extensions/linux.js';
import { setAsDefaultApi } from './extension.js';
import './workers.js';
import { getService, ILifecycleService, initialize, ITaskService } from '@codingame/monaco-vscode-api';
import { LifecyclePhase } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/lifecycle/common/lifecycle';
import { initUserConfiguration } from '@codingame/monaco-vscode-configuration-service-override';
import { createIndexedDBProviders, registerFileSystemOverlay } from '@codingame/monaco-vscode-files-service-override';
import { basename, dirname } from '@jspm/core/nodelibs/path';
import * as vscode from 'vscode';
import 'vscode/localExtensionHost';
import './default-extensions.js';
import { GALLERY, installExtensionsInMachine, restoreExtensions } from './extensions/gallery.js';
import { NODE_PORT } from './extensions/paths.js';
import { HOME } from './environment.js';
import { ORIGIN } from './ports/connection.js';
import './ports/attributes.js';
import { startPorts } from './ports/ports.js';
import { registerProjectCommands } from './projects/commands.js';
import { addressOf, NAME, PROJECT } from './projects/current.js';
import { cloneIfAsked, followLink, isFromElsewhere, openCurrentProject } from './projects/open.js';
import { GuestFiles } from './files.js';
import { startGuest } from './guest.js';
import { addLanguageIfAsked, registerLanguageCommands } from './languages/commands.js';
import { startLanguageServers } from './language-servers.js';
import { MachineFiles } from './machine-files.js';
import { NodeHost } from './node/host.js';
import { serveNodePrograms } from './node/programs.js';
import './extensions/built-in.js';
import './extensions/restart.js';
import './ocaml.js';
import { watchVersion } from './new-version.js';
import { watchSpace } from './space.js';
import { startSearch } from './search.js';
import { startWorker } from './service-worker/start.js';
import { secrets } from './secrets.js';
import { services } from './services.js';
import { GuestTerminals } from './terminal.js';

await followLink();
document.title = NAME;
const [project] = await Promise.all([openCurrentProject(), startWorker('service')]);
const guest = startGuest(project.fs).then(restoreExtensions);
guest.then((vm) => { window.vm = vm; });

await createIndexedDBProviders();
const machineFiles = new MachineFiles(guest);
const files = new GuestFiles(project.fs, PROJECT, machineFiles);
files.onDidChangeFile((changes) => changes.forEach(({ resource }) => {
  if (resource.path.startsWith(`${PROJECT}/`)) project.markChanged(resource.path.slice(PROJECT.length));
}));
registerFileSystemOverlay(1, files);
installExtensionsInMachine(guest);
const nodeHost = new NodeHost(guest, machineFiles);
serveNodePrograms(guest, machineFiles);
await initUserConfiguration(JSON.stringify({
  'workbench.colorTheme': 'Dark Modern',
  'workbench.iconTheme': 'vs-seti',
  'workbench.startupEditor': 'none',
  'files.autoSave': 'afterDelay',
  'files.exclude': { '**/_build': true },
  'terminal.integrated.defaultProfile.linux': 'bash',
  'java.server.launchMode': 'Standard',
  'java.jdt.ls.vmargs': '-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xmx1G -Xms200m -Xlog:disable',
}));

const openWorkspace = async (workspace) => {
  const { path } = workspace?.folderUri ?? {};
  if (path && dirname(path) !== HOME) return false;
  window.location.assign(addressOf(path && basename(path)));
  return true;
};
const readme = project.fs.list('/').find((name) => /^readme\.md$/i.test(name));

await initialize(services(new GuestTerminals(guest)), document.querySelector('#workbench'), {
  workspaceProvider: { trusted: true, workspace: { folderUri: vscode.Uri.file(PROJECT) }, open: openWorkspace },
  enableWorkspaceTrust: isFromElsewhere(),
  secretStorageProvider: secrets,
  enabledExtensionProposedApi: [],
  productConfiguration: { nameShort: 'client-ide', nameLong: 'client-ide', extensionsGallery: GALLERY, linkProtectionTrustedDomains: ['https://github.com', 'https://open-vsx.org', ORIGIN] },
  get messagePorts() { return new Map([[NODE_PORT, nodeHost.openPort()]]); },
  defaultLayout: { editors: readme ? [{ uri: vscode.Uri.file(`${PROJECT}/${readme}`), viewColumn: 1 }] : [], force: false },
}, { userHome: vscode.Uri.file(HOME) });

await setAsDefaultApi();
(await getService(ITaskService)).registerSupportedExecutions(true, true, true);
await startSearch(files);
startLanguageServers(guest, files);
registerProjectCommands(guest, project.fs);
startPorts(guest);
watchSpace(guest, project, files);
watchVersion();
registerLanguageCommands(guest, project.fs);
if (!vscode.workspace.isTrusted) await (await getService(ILifecycleService)).when(LifecyclePhase.Eventually);
vscode.commands.executeCommand('workbench.action.terminal.focus');
await Promise.all([addLanguageIfAsked(guest, project), cloneIfAsked(guest, project)]);
