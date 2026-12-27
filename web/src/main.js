import { initialize } from '@codingame/monaco-vscode-api';
import getConfiguration, { initUserConfiguration } from '@codingame/monaco-vscode-configuration-service-override';
import getDialogs from '@codingame/monaco-vscode-dialogs-service-override';
import getEnvironment from '@codingame/monaco-vscode-environment-service-override';
import getExplorer from '@codingame/monaco-vscode-explorer-service-override';
import getExtensions from '@codingame/monaco-vscode-extensions-service-override';
import { createIndexedDBProviders, registerFileSystemOverlay } from '@codingame/monaco-vscode-files-service-override';
import getKeybindings from '@codingame/monaco-vscode-keybindings-service-override';
import getLanguages from '@codingame/monaco-vscode-languages-service-override';
import getLifecycle from '@codingame/monaco-vscode-lifecycle-service-override';
import getLog from '@codingame/monaco-vscode-log-service-override';
import getMarkers from '@codingame/monaco-vscode-markers-service-override';
import getModel from '@codingame/monaco-vscode-model-service-override';
import getNotifications from '@codingame/monaco-vscode-notifications-service-override';
import getOutline from '@codingame/monaco-vscode-outline-service-override';
import getOutput from '@codingame/monaco-vscode-output-service-override';
import getPreferences from '@codingame/monaco-vscode-preferences-service-override';
import getQuickAccess from '@codingame/monaco-vscode-quickaccess-service-override';
import getScm from '@codingame/monaco-vscode-scm-service-override';
import getSearch from '@codingame/monaco-vscode-search-service-override';
import getSnippets from '@codingame/monaco-vscode-snippets-service-override';
import getStorage from '@codingame/monaco-vscode-storage-service-override';
import getTerminal from '@codingame/monaco-vscode-terminal-service-override';
import getTextmate from '@codingame/monaco-vscode-textmate-service-override';
import getTheme from '@codingame/monaco-vscode-theme-service-override';
import getBanner from '@codingame/monaco-vscode-view-banner-service-override';
import getStatusBar from '@codingame/monaco-vscode-view-status-bar-service-override';
import getTitleBar from '@codingame/monaco-vscode-view-title-bar-service-override';
import getWorkbench from '@codingame/monaco-vscode-workbench-service-override';
import getWorkingCopy from '@codingame/monaco-vscode-working-copy-service-override';
import getWorkspaceTrust from '@codingame/monaco-vscode-workspace-trust-service-override';
import * as vscode from 'vscode';
import 'vscode/localExtensionHost';
import '@codingame/monaco-vscode-cpp-default-extension';
import '@codingame/monaco-vscode-go-default-extension';
import '@codingame/monaco-vscode-json-default-extension';
import '@codingame/monaco-vscode-make-default-extension';
import '@codingame/monaco-vscode-markdown-basics-default-extension';
import '@codingame/monaco-vscode-python-default-extension';
import '@codingame/monaco-vscode-shellscript-default-extension';
import '@codingame/monaco-vscode-theme-defaults-default-extension';
import '@codingame/monaco-vscode-theme-seti-default-extension';
import extensionHostWorkerMain from '@codingame/monaco-vscode-api/workers/extensionHost.worker?worker&url';
import OutputLinkDetectionWorker from '@codingame/monaco-vscode-output-service-override/worker?worker&url';
import LocalFileSearchWorker from '@codingame/monaco-vscode-search-service-override/worker?worker&url';
import TextMateWorker from '@codingame/monaco-vscode-textmate-service-override/worker?worker&url';
import editorWorkerService from 'monaco-editor/esm/vs/editor/editor.worker.js?worker&url';
import { EXAMPLE } from './example.js';
import { GuestFiles } from './files.js';
import { PROJECT, startGuest } from './guest.js';
import { startLanguageServers } from './language-servers.js';
import './ocaml.js';
import { openProject } from './storage.js';
import { GuestTerminals } from './terminal.js';

const WORKERS = { editorWorkerService, extensionHostWorkerMain, TextMateWorker, OutputLinkDetectionWorker, LocalFileSearchWorker };
window.MonacoEnvironment = {
  getWorkerUrl: (_, label) => WORKERS[label],
  getWorkerOptions: () => ({ type: 'module' }),
};

const project = await openProject(EXAMPLE);
const guest = startGuest(project.fs);
guest.then((vm) => { window.vm = vm; });

await createIndexedDBProviders();
const files = new GuestFiles(project.fs, PROJECT);
files.onDidChangeFile((changes) => changes.forEach(({ resource }) => project.markChanged(resource.path.slice(PROJECT.length))));
registerFileSystemOverlay(1, files);
await initUserConfiguration(JSON.stringify({
  'workbench.colorTheme': 'Default Dark Modern',
  'workbench.iconTheme': 'vs-seti',
  'files.autoSave': 'afterDelay',
  'files.exclude': { '**/_build': true },
  'terminal.integrated.defaultProfile.linux': 'bash',
}));

await initialize({
  ...getLog(),
  ...getExtensions({ enableWorkerExtensionHost: true }),
  ...getModel(),
  ...getNotifications(),
  ...getDialogs(),
  ...getConfiguration(),
  ...getKeybindings(),
  ...getTextmate(),
  ...getTheme(),
  ...getLanguages(),
  ...getPreferences(),
  ...getOutline(),
  ...getBanner(),
  ...getStatusBar(),
  ...getTitleBar(),
  ...getSnippets(),
  ...getOutput(),
  ...getTerminal(new GuestTerminals(guest)),
  ...getSearch(),
  ...getMarkers(),
  ...getStorage(),
  ...getLifecycle(),
  ...getEnvironment(),
  ...getWorkspaceTrust(),
  ...getWorkingCopy(),
  ...getScm(),
  ...getExplorer(),
  ...getQuickAccess({ isKeybindingConfigurationVisible: () => true, shouldUseGlobalPicker: () => true }),
  ...getWorkbench(),
}, document.querySelector('#workbench'), {
  workspaceProvider: { trusted: true, workspace: { folderUri: vscode.Uri.file(PROJECT) }, open: async () => false },
  productConfiguration: { nameShort: 'client-ide', nameLong: 'client-ide' },
  defaultLayout: { editors: [{ uri: vscode.Uri.file(`${PROJECT}/README.md`), viewColumn: 1 }], force: false },
}, { userHome: vscode.Uri.file('/home/user') });

await vscode.commands.executeCommand('workbench.action.terminal.focus');
startLanguageServers(guest, files);
