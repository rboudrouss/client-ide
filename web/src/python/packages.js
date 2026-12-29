import { projectEnvironment } from '../projects/environment.js';
import { PROJECT } from '../projects/current.js';
import finder from './packages.py?raw';

const IMPORTED = /^\s*(?:from|import)\s+([A-Za-z_]\w*)/gm;
const STAMP = 'stat -c %n:%Y /usr/lib/python3*/site-packages ~/.local/lib/python3*/site-packages .venv/lib/python3*/site-packages venv/lib/python3*/site-packages 2>/dev/null';

export const importsOf = (text) => [...text.matchAll(IMPORTED)].map(([, name]) => name);

export class InstalledPackages {
  #guest;
  #found = new Set();
  #looked = '';
  files = {};
  directories = [];

  constructor(guest) {
    this.#guest = guest;
  }

  async add(names) {
    const missing = [...names].filter((name) => !this.#found.has(name));
    if (!missing.length) return false;
    const vm = await this.#guest;
    const options = { cwd: PROJECT, env: projectEnvironment() };
    const looked = `${missing} ${(await vm.exec('sh', ['-c', STAMP], options)).stdout}`;
    if (looked === this.#looked) return false;
    this.#looked = looked;
    const { exitCode, stdout } = await vm.exec('python', ['-P', '-c', finder, ...missing, ...this.#found], options);
    if (exitCode !== 0) return false;
    const { directories, found, files } = JSON.parse(stdout);
    if (found.every((name) => this.#found.has(name))) return false;
    this.#found = new Set(found);
    this.directories = directories;
    this.files = files;
    return true;
  }
}
