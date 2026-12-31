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
import { watchPages } from './ports/pages.js';
import { startPorts } from './ports/ports.js';
import { followTheme } from './page-colors.js';
import { registerProjectCommands } from './projects/commands.js';
import { addressOf, IS_EMBEDDED, NAME, PROJECT } from './projects/current.js';
import { projectEnvironment } from './projects/environment.js';
import { cloneIfAsked, followLink, isForSomething, isFromElsewhere, reportBrokenLink } from './projects/open.js';
import { GuestFiles } from './files.js';
import { addLanguageIfAsked, registerLanguageCommands } from './languages/commands.js';
import { KNOWN_PUBLISHERS } from './languages/toolkits.js';
import { startLanguageServers } from './language-servers.js';
import { LIVE_SESSION } from './live/address.js';
import { enterSession, showEnd } from './live/guest.js';
import { joinSession } from './live/session.js';
import { started } from './loading.js';
import { connectToMachine } from './machine/connection.js';
import { RemoteMachine } from './machine/remote.js';
import './extensions/built-in.js';
import './extensions/restart.js';
import { DevShell } from './nix/dev-shell.js';
import './nix/grammar.js';
import { startNix } from './nix/nix.js';
import './ocaml.js';
import { openNotebooksAsSuch, registerNotebooks } from './notebook/controller.js';
import { announceNewVersion, watchVersion } from './new-version.js';
import { rememberOpenEditors } from './open-editors.js';
import { watchSpace } from './space.js';
import { keepFolder, linkedFolder } from './folder/folder.js';
import { startSearch } from './search.js';
import { linkCompilation } from './python/compilation.js';
import { startScreen } from './screen/screen.js';
import { registerRunCommands } from './run/commands.js';
import { openFirstTerminal } from './run/terminal.js';
import { arrangeEmbedded } from './share/arrange-embedded.js';
import { finishOpening } from './share/opened.js';
import { registerSharePanel, showLiveStatus } from './share/panel.js';
import { startWorker } from './service-worker/start.js';
import { secrets, temporarySecrets } from './secrets.js';
import { services } from './services.js';
import { startTests } from './testing/explorer.js';
import { isolateWebviews } from './webviews.js';
import { registerWelcome, showWelcome } from './welcome/tab.js';
import { GuestTerminals } from './terminal.js';

await followLink();
document.title = NAME;
await startWorker('service');
const session = LIVE_SESSION && await joinSession().catch(({ message }) => showEnd(message));
const machine = await (session ? Promise.race([RemoteMachine.connect(session.port), session.ended.then(showEnd)]) : RemoteMachine.connect(connectToMachine(NAME).port));
const linking = session ? undefined : linkedFolder();
const shell = new DevShell(machine);
const guest = machine.ready().then(async () => {
  await Promise.all([session || restoreExtensions(machine), machine.canWrite && shell.restore()]);
  return machine;
});
guest.then(() => {
  window.vm = machine;
  performance.mark('machine');
});
machine.on('otherVersion', announceNewVersion);

await createIndexedDBProviders();
const files = new GuestFiles(machine);
registerFileSystemOverlay(1, files);
installExtensionsInMachine(guest);
await initUserConfiguration(JSON.stringify({
  'workbench.colorTheme': 'Dark Modern',
  'workbench.iconTheme': 'vs-seti',
  'workbench.startupEditor': 'none',
  'files.autoSave': 'afterDelay',
  'files.exclude': { '**/_build': true },
  'terminal.integrated.defaultProfile.linux': 'bash',
  'nil.nix.flake.nixpkgsInputName': null,
  'rust-analyzer.server.path': '/opt/wasm/rust/rust-analyzer',
  'rust-analyzer.inlayHints.implicitDrops.enable': false,
  'rust-analyzer.testExplorer': true,
  'zig.path': 'zig',
  'zig.zls.enabled': 'on',
  'zig.zls.path': '/opt/wasm/zig/zls',
  'java.server.launchMode': 'Standard',
  'java.jdt.ls.vmargs': '-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xmx1G -Xms200m -Xlog:disable',
}));

const openNodePort = () => {
  const { port1, port2 } = new MessageChannel();
  guest.then((vm) => {
    port2.postMessage({ environment: projectEnvironment() });
    vm.serveNode(port2);
  });
  return port1;
};
registerSharePanel(guest, machine);
registerRunCommands(guest);
startScreen(machine);

const openWorkspace = async (workspace) => {
  const { path } = workspace?.folderUri ?? {};
  if (path && dirname(path) !== HOME) return false;
  window.location.assign(addressOf(path && basename(path)));
  return true;
};
const readme = (await machine.files.readdir(PROJECT)).map(({ name }) => name).find((name) => /^readme\.md$/i.test(name));

isolateWebviews();
await initialize(services(new GuestTerminals(guest)), document.querySelector('#workbench'), {
  workspaceProvider: { trusted: true, workspace: { folderUri: vscode.Uri.file(PROJECT) }, open: openWorkspace },
  enableWorkspaceTrust: isFromElsewhere() && !IS_EMBEDDED && !session,
  secretStorageProvider: session ? temporarySecrets() : secrets,
  enabledExtensionProposedApi: [],
  productConfiguration: { nameShort: 'client-ide', nameLong: 'client-ide', extensionsGallery: GALLERY, trustedExtensionPublishers: KNOWN_PUBLISHERS, linkProtectionTrustedDomains: ['https://github.com', 'https://open-vsx.org', ORIGIN] },
  get messagePorts() { return new Map([[NODE_PORT, openNodePort()]]); },
  defaultLayout: { editors: readme ? [{ uri: vscode.Uri.file(`${PROJECT}/${readme}`), viewColumn: 1 }] : [], force: false },
}, { userHome: vscode.Uri.file(HOME) });

performance.mark('workbench');
started();
await setAsDefaultApi();
followTheme();
await openNotebooksAsSuch();
await rememberOpenEditors();
(await getService(ITaskService)).registerSupportedExecutions(true, true, true);
await startSearch(files);
if (machine.canWrite) startLanguageServers(guest, files, machine.prepareFor);
if (machine.canWrite) startNix(guest, machine, files, shell);
registerProjectCommands(guest);
startPorts(guest);
watchPages(files);
showLiveStatus();
const folder = await linking;
if (folder) keepFolder(machine, folder);
if (session) enterSession(session);
else watchSpace(guest, machine, files);
watchVersion();
reportBrokenLink();
if (IS_EMBEDDED) arrangeEmbedded();
registerLanguageCommands(guest);
registerWelcome(guest);
if (machine.canWrite) registerNotebooks(guest);
linkCompilation(guest);
if (machine.canWrite) startTests(guest).catch((error) => console.warn(error));
if (!vscode.workspace.isTrusted) await (await getService(ILifecycleService)).when(LifecyclePhase.Eventually);
if (machine.canWrite) openFirstTerminal();
if (machine.isNew && !session && !folder && !isForSomething()) await showWelcome(guest);
await Promise.all([addLanguageIfAsked(guest, machine), cloneIfAsked(guest, machine), finishOpening(guest)]);
