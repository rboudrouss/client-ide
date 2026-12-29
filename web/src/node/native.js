import { dirname, join } from '@jspm/core/nodelibs/path';

const FOR_LINUX = /^(.+)-linux-arm64-(?:musl|gnu)$/;
const INSTALLER = '/prebuild-install/';

function startLightningCss(loader, directory) {
  const from = loader.requireFrom(join(directory, 'index.mjs'));
  const { Environment, napi } = from('napi-wasm');
  const { await_promise_sync: awaitPromise, createBundleAsync } = from('./async.mjs');
  let environment;
  const random = (start, size) => crypto.getRandomValues(new Uint8Array(environment.memory.buffer, start, size));
  const module = new WebAssembly.Module(from('node:fs').readFileSync(join(directory, 'lightningcss_node.wasm')));
  const instance = new WebAssembly.Instance(module, { env: { ...napi, await_promise_sync: awaitPromise, __getrandom_v03_custom: random } });
  instance.exports.register_module();
  environment = new Environment(instance);
  return { ...environment.exports, bundleAsync: createBundleAsync(environment) };
}

function startBinding(loader, directory) {
  const binding = loader.requireFrom(directory)(directory);
  delete binding.__napiBindingTarget;
  return binding;
}

const OTHERS = {
  lightningcss: ['lightningcss-wasm', startLightningCss],
  '@rollup/rollup': ['@rollup/wasm-node', (loader, directory) => loader.requireFrom(directory)(join(directory, 'dist/native.js'))],
};

const isInstalling = ({ main }) => main?.filename.includes(INSTALLER);

function loadWebAssembly(loader, bridge, filename) {
  const from = loader.requireFrom(filename);
  let directory = dirname(filename);
  while (!from('node:fs').existsSync(join(directory, 'package.json')) && directory !== '/') directory = dirname(directory);
  const { name, version } = from(join(directory, 'package.json'));
  const [, library] = FOR_LINUX.exec(name) ?? [];
  if (!library) return undefined;
  const [replacement, start] = OTHERS[library] ?? [`${library}-wasm32-wasi`, startBinding];
  const found = bridge.callSync('webAssemblyPackage', [replacement, version]);
  return found && start(loader, found);
}

export function createAddon({ bridge, loader, program, sqlite }, filename) {
  const own = sqlite.addon(filename);
  if (own || !program) return own;
  return isInstalling(loader) ? {} : loadWebAssembly(loader, bridge, filename);
}
