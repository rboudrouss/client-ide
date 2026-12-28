import { HOME } from '../../environment.js';
import { hashArchive, sourceName } from './archive.js';
import registerScript from './register.sh?raw';
import { readTarball, TarballFiles } from './tarball.js';

const DIRECTORY = 'nix-sources';
export const NIX_ENVIRONMENT = { NIX_CACHE_HOME: `${HOME}/.local/state/nix/cache` };
const EXTENSION = '.tar';
const PARTIAL = 'partial-';
const STORE = '/nix/store';

const openDirectory = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(DIRECTORY, { create: true });

export async function forgetSources() {
  await (await navigator.storage.getDirectory()).removeEntry(DIRECTORY, { recursive: true }).catch(() => {});
}

function measuring(report) {
  let received = 0;
  return new TransformStream({
    transform(chunk, controller) {
      received += chunk.length;
      report(received);
      controller.enqueue(chunk);
    },
  });
}

export class NixSources {
  #vm;
  #mounted = new Map();
  #adding = new Map();

  constructor(vm) {
    this.#vm = vm;
  }

  async restore() {
    const directory = await openDirectory();
    for await (const name of directory.keys()) {
      if (name.startsWith(PARTIAL)) await directory.removeEntry(name);
      else await this.#mount(name.slice(0, -EXTENSION.length), async () => (await directory.getFileHandle(name)).createSyncAccessHandle());
    }
  }

  async #mount(name, open) {
    const files = new TarballFiles(open);
    await this.#vm.mount(`${STORE}/${name}`, files, { readOnly: true });
    this.#mounted.set(name, files);
    return files;
  }

  add(key, download, report) {
    if (!this.#adding.has(key)) {
      const adding = this.#add(key, download, report);
      this.#adding.set(key, adding);
      adding.catch(() => this.#adding.delete(key));
    }
    return this.#adding.get(key);
  }

  async #add(key, download, report) {
    const directory = await openDirectory();
    const file = await directory.getFileHandle(`${PARTIAL}${key}`, { create: true });
    const handle = await file.createSyncAccessHandle();
    handle.truncate(0);
    let at = 0;
    const content = (await download()).pipeThrough(measuring(report)).pipeThrough(new DecompressionStream('gzip'));
    for await (const chunk of content) at += handle.write(chunk, { at });
    const { root, modified } = readTarball(handle);
    const { size, digest } = hashArchive(handle, root);
    handle.flush();
    handle.close();
    const name = sourceName(digest);
    const path = `${STORE}/${name}`;
    if (!this.#mounted.has(name)) {
      await file.move(`${name}${EXTENSION}`);
      const registration = `${[path, digest.toHex(), size, '', 0].join('\n')}\n`;
      const { exitCode, stderr } = await this.#vm.exec('sh', ['-c', registerScript, 'register', path, key], { user: 'user', env: NIX_ENVIRONMENT, input: registration });
      if (exitCode) throw new Error(stderr);
      await this.#mount(name, () => file.createSyncAccessHandle());
    }
    return { path, narHash: `sha256-${digest.toBase64()}`, lastModified: modified };
  }
}
