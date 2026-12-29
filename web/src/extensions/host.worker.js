import './linux.js';
import './node-buffer.js';
import { join } from '@jspm/core/nodelibs/path';
import '@codingame/monaco-vscode-api/workers/extensionHost.worker';
import { ExtHostExtensionService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/api/worker/extHostExtensionService';
import { installDebugAdapters } from './debug.js';
import './terminals.js';
import { HOME } from '../environment.js';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import { nestedWorker } from './nested-worker.js';
import { inMachine, NODE_PORT } from './paths.js';

const NativeWorker = self.Worker;
const WITH_A_WASM_SERVER = ['ejgallego.coq-lsp'];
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

const isInMachine = ({ extensionLocation }) => extensionLocation.scheme === 'file';

const ask = (port, method) => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }) => resolve(data.result);
  port.postMessage({ adopted: port2 }, [port2]);
  port1.postMessage({ method, args: [] });
});

const environmentFrom = (port) => new Promise((resolve) => {
  port.onmessage = ({ data }) => resolve(data.environment);
});

let runtime;
let provided = () => undefined;
async function createSharedRuntime() {
  self.Worker = nestedWorker(NativeWorker, self.Worker);
  const [{ createRuntime }, port] = await Promise.all([import('../node/runtime.js'), nodePort.promise]);
  const env = await environmentFrom(port);
  const [pid, databaseLocks] = await Promise.all([ask(port, 'pid'), ask(port, 'databaseLocks')]);
  return createRuntime({ port, pid, databaseLocks, env, cwd: HOME, external: (request, from) => provided(request, from) });
}
const startRuntime = () => (runtime ??= createSharedRuntime());
installDebugAdapters(startRuntime);

const { _loadCommonJSModule: loadBrowserModule, $deltaExtensions: changeExtensions } = ExtHostExtensionService.prototype;
Object.assign(ExtHostExtensionService.prototype, {
  $deltaExtensions(delta) {
    return changeExtensions.call(this, { ...delta, toAdd: inMachine(delta.toAdd, URI.file) });
  },
  _getEntryPoint: (extension) => (isInMachine(extension) && !WITH_A_WASM_SERVER.includes(extension.identifier.value.toLowerCase()) ? extension.main : extension.browser),
  async _loadCommonJSModule(extension, module, times) {
    if (!extension || !isInMachine(extension)) return loadBrowserModule.call(this, extension, module, times);
    await this._extHostLocalizationService.initializeLocalizedMessages(extension);
    provided = (request, from) => (request === 'vscode' ? this._fakeModules.getModule(request, module.with({ path: from })) : undefined);
    const { loader } = await startRuntime();
    const load = async (path) => {
      await loader.import(path, '/');
      return loader.load(loader.resolve(path, '/'));
    };
    try {
      return await load(module.path);
    } catch (error) {
      if (!extension.browser) throw error;
      console.warn(extension.id, error);
      return load(join(extension.extensionLocation.path, extension.browser));
    }
  },
  _loadESMModule(...options) {
    return this._loadCommonJSModule(...options);
  },
});
