import { HOME } from '../environment.js';
import { EXAMPLE } from '../example.js';
import { deleteProject, openProject } from '../storage.js';
import { SeenByMachine } from './seen.js';
import { ProjectShortcuts } from './shortcuts.js';

const WITH_EXAMPLE = 'project';
const EVENTS_DELAY = 10;

export class MountedProject {
  #stored;
  #listeners = new Set();
  #changes = [];

  static open = async (name, machine) => new MountedProject(name, await openProject(name, name === WITH_EXAMPLE ? EXAMPLE : undefined), machine);

  constructor(name, stored, machine) {
    this.#stored = stored;
    this.name = name;
    this.root = `${HOME}/${name}`;
    this.fs = stored.fs;
    const seen = new SeenByMachine(this.fs);
    this.shortcuts = new ProjectShortcuts(this.fs, this.root, seen);
    this.mounted = machine.then((vm) => vm.mount(this.root, seen));
    this.fs.onChange(({ type, path, to }) => {
      this.#changed({ type, path });
      if (type === 'rename') this.#changed({ type, path: to });
    });
  }

  #changed({ type, path }) {
    this.#stored.markChanged(path);
    if (!this.#changes.length) setTimeout(() => this.#announce(), EVENTS_DELAY);
    this.#changes.push({ type: type === 'rename' ? this.fs.exists(path) ? 'create' : 'remove' : type, path: this.root + path });
  }

  #announce() {
    const changes = this.#changes;
    this.#changes = [];
    this.#listeners.forEach(({ onChanges }) => onChanges(changes));
  }

  attach(listener) {
    const { isNew } = this.#stored;
    this.#stored.isNew = false;
    this.#listeners.add(listener);
    this.#stored.onFailure = (error) => this.#listeners.forEach(({ onFailure }) => onFailure(error));
    return isNew;
  }

  detach = (listener) => this.#listeners.delete(listener);

  * #files(excluded, directory = '') {
    for (const { name, type } of this.fs.readdir(directory || '/')) {
      if (excluded.has(name)) continue;
      const path = `${directory}/${name}`;
      if (type === 'dir') yield* this.#files(excluded, path);
      else if (type === 'file') yield { path: path.slice(1), mode: this.fs.stat(path).mode & 0o777, content: this.fs.readFile(path) };
    }
  }

  files = (excluded) => [...this.#files(new Set(excluded))];

  contains = (path) => path.startsWith(`${this.root}/`);

  empty(path) {
    const directory = path.slice(this.root.length);
    for (const name of this.fs.list(directory || '/')) this.fs.rm(`${directory}/${name}`, { recursive: true });
  }

  async delete() {
    this.empty(this.root);
    this.#stored.forgetChanges();
    this.#stored.isNew = true;
    await deleteProject(this.name);
  }
}
