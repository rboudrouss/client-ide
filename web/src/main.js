import './extensions/linux.js';
import './workers.js';
import { initialize } from '@codingame/monaco-vscode-api';
import { initUserConfiguration } from '@codingame/monaco-vscode-configuration-service-override';
import { createIndexedDBProviders, registerFileSystemOverlay } from '@codingame/monaco-vscode-files-service-override';
import * as vscode from 'vscode';
import 'vscode/localExtensionHost';
import './default-extensions.js';
import { EXAMPLE } from './example.js';
import { GALLERY, installExtensionsInMachine } from './extensions/gallery.js';
import { NODE_PORT } from './extensions/paths.js';
import { startServiceWorker } from './extensions/service-worker.js';
import { PROJECT } from './environment.js';
import { GuestFiles } from './files.js';
import { startGuest } from './guest.js';
import { startLanguageServers } from './language-servers.js';
import { MachineFiles } from './machine-files.js';
import { NodeHost } from './node/host.js';
import './ocaml.js';
import { startSearch } from './search.js';
import { services } from './services.js';
import { openProject } from './storage.js';
import { GuestTerminals } from './terminal.js';

const [project] = await Promise.all([openProject(EXAMPLE), startServiceWorker()]);
const guest = startGuest(project.fs);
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
await initUserConfiguration(JSON.stringify({
  'workbench.colorTheme': 'Default Dark Modern',
  'workbench.iconTheme': 'vs-seti',
  'workbench.startupEditor': 'none',
  'files.autoSave': 'afterDelay',
  'files.exclude': { '**/_build': true },
  'terminal.integrated.defaultProfile.linux': 'bash',
}));

await initialize(services(new GuestTerminals(guest)), document.querySelector('#workbench'), {
  workspaceProvider: { trusted: true, workspace: { folderUri: vscode.Uri.file(PROJECT) }, open: async () => false },
  productConfiguration: { nameShort: 'client-ide', nameLong: 'client-ide', extensionsGallery: GALLERY },
  get messagePorts() { return new Map([[NODE_PORT, nodeHost.openPort()]]); },
  defaultLayout: { editors: [{ uri: vscode.Uri.file(`${PROJECT}/README.md`), viewColumn: 1 }], force: false },
}, { userHome: vscode.Uri.file('/home/user') });

await startSearch(files);
await vscode.commands.executeCommand('workbench.action.terminal.focus');
startLanguageServers(guest, files);
