import './linux.js';
import '@codingame/monaco-vscode-api/workers/extensionHost.worker';
import { ExtHostExtensionService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/api/worker/extHostExtensionService';
import { ENVIRONMENT, PROJECT } from '../environment.js';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import { inMachine, NODE_PORT } from './paths.js';

const NativeWorker = self.Worker;
const startHost = self.onmessage;
const nodePort = Promise.withResolvers();
self.onmessage = (event) => {
  const { type, data } = event.data;
  if (type === 'vscode.init') {
    nodePort.resolve(data.get(NODE_PORT));
    data.delete(NODE_PORT);
  }
  startHost(event);
};

let runtime;
async function startRuntime(external) {
  const [{ createRuntime }, port] = await Promise.all([import('../node/runtime.js'), nodePort.promise]);
  return createRuntime({ port, env: { ...ENVIRONMENT }, cwd: PROJECT, external, Worker: NativeWorker });
}

const { _loadCommonJSModule: loadBrowserModule, $deltaExtensions: changeExtensions } = ExtHostExtensionService.prototype;
Object.assign(ExtHostExtensionService.prototype, {
  $deltaExtensions(delta) {
    return changeExtensions.call(this, { ...delta, toAdd: inMachine(delta.toAdd, URI.file) });
  },
  _getEntryPoint: ({ browser, main }) => browser ?? main,
  async _loadCommonJSModule(extension, module, times) {
    if (!extension || extension.browser) return loadBrowserModule.call(this, extension, module, times);
    await this._extHostLocalizationService.initializeLocalizedMessages(extension);
    runtime ??= startRuntime((request, from) => (request === 'vscode' ? this._fakeModules.getModule(request, module.with({ path: from })) : undefined));
    const { loader } = await runtime;
    return loader.load(loader.resolve(module.path, '/'));
  },
});
