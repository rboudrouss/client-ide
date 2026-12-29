import * as vscode from 'vscode';
import { NAME, PROJECT } from '../projects/current.js';
import { registerCommand } from '../commands.js';
import { listProjects, openDatabase, settled, STORE } from '../storage.js';
import { Folder, Project, Sync } from './sync.js';

const DATABASE = 'client-ide.folders';
const CHANGE_DELAY = 200;
const SAVE_DELAY = 1000;
const MOST_NAMED = 5;
const ACCESS = { mode: 'readwrite' };
const MENU = 'client-ide.folder.menu';

export const canOpenFolders = 'showDirectoryPicker' in window;

async function inStore(mode, action) {
  const database = await openDatabase(DATABASE);
  try {
    return await settled(action(database.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    database.close();
  }
}
const readFolder = (name) => inStore('readonly', (store) => store.get(name));
const writeFolder = (name, folder) => inStore('readwrite', (store) => store.put(folder, name));
export const forgetFolder = (name) => inStore('readwrite', (store) => store.delete(name));

const named = (paths) => (paths.length > MOST_NAMED ? `${paths.slice(0, MOST_NAMED).join(', ')} and ${paths.length - MOST_NAMED} others` : paths.join(', '));

export async function chooseFolder() {
  const handle = await window.showDirectoryPicker(ACCESS).catch((error) => {
    if (error.name !== 'AbortError') throw error;
  });
  if (!handle) return undefined;
  const projects = await listProjects();
  for (const project of projects) {
    if (await (await readFolder(project))?.handle.isSameEntry(handle)) return project;
  }
  const base = handle.name.replace(/[^\w.@+-]+/g, '-').replace(/^\.+/, '') || 'folder';
  let name = base;
  for (let count = 2; projects.includes(name); count++) name = `${base}-${count}`;
  await writeFolder(name, { handle, known: new Map() });
  return name;
}

class Connection {
  #machine;
  #handle;
  #known;
  #sync;
  #status = vscode.window.createStatusBarItem('client-ide.folder', vscode.StatusBarAlignment.Left, 50);
  #changed = new Set();
  #failed = new Map();
  #timer;
  #saving;
  #observer;
  #isOn = false;

  constructor(machine, { handle, known }) {
    this.#machine = machine;
    this.#handle = handle;
    this.#known = known;
    this.#sync = new Sync({ folder: new Folder(handle), project: new Project(machine), known, report: { conflict: this.#askAbout, failure: (path, { message }) => this.#failed.set(path, message), progress: this.#showProgress } });
    this.#status.command = MENU;
    this.#status.show();
    machine.on('changes', (changes) => this.#isOn && this.#noteChanges(changes.map(({ path }) => path.slice(PROJECT.length + 1))));
  }

  #show(icon, tooltip) {
    this.#status.text = `$(${icon}) ${this.#handle.name}`;
    this.#status.tooltip = tooltip;
  }

  #showProgress = (done, total) => {
    if (total > MOST_NAMED) this.#show('sync~spin', `${done} of ${total} files compared`);
  };

  #askAbout = async (paths) => {
    const folder = 'Keep the Folder\'s';
    const answer = await vscode.window.showWarningMessage(
      `${named(paths)} changed both here and in the folder ${this.#handle.name}. Which version is kept?`, { modal: true, detail: 'The other version is lost.' }, folder, 'Keep This Project\'s');
    if (!answer) throw new Error(`${named(paths)} changed on both sides`);
    return answer === folder ? 'folder' : 'project';
  };

  #save() {
    this.#saving ??= setTimeout(() => {
      this.#saving = undefined;
      writeFolder(NAME, { handle: this.#handle, known: this.#known });
    }, SAVE_DELAY);
  }

  async #run(update) {
    if (!this.#isOn) return;
    this.#failed.clear();
    try {
      await update();
      this.#save();
      if (!this.#isOn) return;
      if (this.#failed.size) this.#show('warning', `Not copied: ${[...this.#failed].map(([path, message]) => `${path} (${message})`).slice(0, MOST_NAMED).join(', ')}`);
      else this.#show('folder-active', `The project and the folder ${this.#handle.name} of this computer are kept the same`);
    } catch (error) {
      this.stop();
      const answer = await vscode.window.showErrorMessage(`The folder ${this.#handle.name} is no longer kept up to date: ${error.message}.`, 'Connect Again');
      if (answer) await this.connect();
    }
  }

  #noteChanges(paths) {
    paths.filter(Boolean).forEach((path) => this.#changed.add(path));
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      const changed = [...this.#changed];
      this.#changed.clear();
      this.#run(() => this.#sync.changed(changed));
    }, CHANGE_DELAY);
  }

  #compareFolder = () => this.#run(this.#sync.folderChanged);

  async #observe() {
    if ('FileSystemObserver' in window) {
      this.#observer = new window.FileSystemObserver((records) => {
        const isPrecise = records.every(({ type, changedHandle }) => ['modified', 'disappeared'].includes(type) || (type === 'appeared' && changedHandle?.kind === 'file'));
        if (isPrecise) this.#noteChanges(records.map(({ relativePathComponents }) => relativePathComponents.join('/')));
        else this.#compareFolder();
      });
      await this.#observer.observe(this.#handle, { recursive: true });
    }
    window.addEventListener('focus', this.#compareFolder);
  }

  async connect() {
    if (this.#isOn) return this.#run(this.#sync.everything);
    if (await this.#handle.requestPermission(ACCESS) !== 'granted') throw new Error(`The access to the folder ${this.#handle.name} was refused.`);
    this.#isOn = true;
    this.#show('sync~spin', `Comparing the project with the folder ${this.#handle.name}`);
    await this.#observe();
    return this.#run(this.#sync.everything);
  }

  stop() {
    this.#isOn = false;
    this.#observer?.disconnect();
    window.removeEventListener('focus', this.#compareFolder);
    this.#show('debug-disconnect', `The folder ${this.#handle.name} is not connected`);
  }

  async start() {
    this.stop();
    if (await this.#handle.queryPermission(ACCESS) === 'granted') return this.connect();
    const answer = await vscode.window.showInformationMessage(`This project is the folder ${this.#handle.name} of this computer. The browser asks again for the access to it.`, 'Connect');
    return answer && this.connect();
  }

  async showMenu() {
    const connect = { label: this.#isOn ? '$(sync) Compare Everything Again' : '$(plug) Connect', run: () => this.connect() };
    const forget = { label: '$(close) Separate the Project from the Folder', description: 'both keep their files', run: () => this.#forget() };
    const chosen = await vscode.window.showQuickPick([connect, forget], { title: `Folder ${this.#handle.name}` });
    await chosen?.run();
  }

  async #forget() {
    this.stop();
    clearTimeout(this.#saving);
    await forgetFolder(NAME);
    this.#status.dispose();
  }
}

export const linkedFolder = async () => (canOpenFolders ? readFolder(NAME) : undefined);

export async function keepFolder(machine, folder) {
  await navigator.locks.request(`client-ide.folder/${NAME}`, async () => {
    const connection = new Connection(machine, folder);
    registerCommand({ id: 'folder.menu', category: 'Project', title: 'Folder of This Computer...' }, () => connection.showMenu());
    connection.start().catch(({ message }) => vscode.window.showErrorMessage(message));
    await new Promise(() => {});
  });
}
