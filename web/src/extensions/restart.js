import { getService, IExtensionService } from '@codingame/monaco-vscode-api';
import { ExtensionHostKind } from '@codingame/monaco-vscode-api/extensions';
import { AbstractExtensionService } from '@codingame/monaco-vscode-extensions-service-override/vscode/vs/workbench/services/extensions/common/abstractExtensionService';
import { registerAction } from '../commands.js';

AbstractExtensionService.prototype._doStopExtensionHosts = async function stopInstalledExtensions() {
  const hosts = this._getExtensionHostManagers(ExtensionHostKind.LocalWebWorker);
  await Promise.all(hosts.map((host) => this._extensionHostManagers.stopOne(host)));
  const stopped = [...this._extensionStatus.values()].filter(({ id }) => this._runningLocations.getRunningLocation(id)?.kind === ExtensionHostKind.LocalWebWorker);
  stopped.forEach((status) => status.clearRuntimeStatus());
  this._onDidChangeExtensionsStatus.fire(stopped.map(({ id }) => id));
};

registerAction({ id: 'workbench.action.restartExtensionHost', category: 'Developer', title: 'Restart Extension Host' }, async () => {
  const extensions = await getService(IExtensionService);
  if (await extensions.stopExtensionHosts('Restart Extension Host')) await extensions.startExtensionHosts();
});
