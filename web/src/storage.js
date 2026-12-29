import { MemoryFs } from 'unkernel/web';

export const STORE = 'files';
const SAVE_DELAY = 300;
const REBUILT = /\/_build(\/|$)/;

export const settled = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const DATABASE = 'client-ide';
const FIRST_PROJECT = 'project';
const databaseOf = (name) => (name === FIRST_PROJECT ? DATABASE : `${DATABASE}/${name}`);

export function openDatabase(name) {
  const request = indexedDB.open(name, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  return settled(request);
}

const below = (path) => IDBKeyRange.bound(`${path}/`, `${path}0`, false, true);

export async function listProjects() {
  const databases = await indexedDB.databases();
  const names = databases.filter(({ name }) => name.startsWith(`${DATABASE}/`)).map(({ name }) => name.slice(DATABASE.length + 1));
  return [FIRST_PROJECT, ...names].sort();
}

export function deleteDatabase(name) {
  const request = indexedDB.deleteDatabase(name);
  return Promise.race([settled(request), new Promise((_, reject) => { request.onblocked = () => reject(new Error(`${name} is open in another tab`)); })]);
}

export const deleteProject = (name) => deleteDatabase(databaseOf(name));

export async function openProject(name, initialFiles) {
  let database;
  const open = async () => {
    database = await openDatabase(databaseOf(name));
    database.onversionchange = () => {
      database.close();
      database = undefined;
    };
  };
  await open();
  const store = database.transaction(STORE).objectStore(STORE);
  const [paths, entries] = await Promise.all([settled(store.getAllKeys()), settled(store.getAll())]);
  const fs = new MemoryFs(paths.length ? undefined : initialFiles);
  paths.forEach((path, i) => {
    const { type, mode, content, target } = entries[i];
    if (type === 'dir') fs.mkdirp(path, { mode });
    else if (type === 'symlink') fs.writeLink(path, target);
    else fs.writeFile(path, content, { mode });
  });

  const changed = new Map();
  const directories = new Set(paths.filter((path, i) => entries[i].type === 'dir'));
  const project = { fs, isNew: !paths.length };
  let timer;
  let lastSave = 0;

  const save = (store, path, isWhole) => {
    const { type, mode } = fs.stat(path) ?? {};
    if (!type) store.delete(path);
    if (directories.has(path) && (isWhole || type !== 'dir')) store.delete(below(path));
    if (type !== 'dir') directories.delete(path);
    if (type === 'file') store.put({ type, mode, content: fs.readFile(path) }, path);
    else if (type === 'symlink') store.put({ type, target: fs.readlink(path) }, path);
    else if (type === 'dir') {
      directories.add(path);
      store.put({ type, mode }, path);
      if (isWhole) for (const name of fs.list(path)) save(store, `${path}/${name}`, true);
    }
  };

  const forgetChanges = () => {
    clearTimeout(timer);
    timer = undefined;
    changed.clear();
  };

  const flush = async () => {
    if (!database) await open();
    clearTimeout(timer);
    timer = undefined;
    lastSave = Date.now();
    const store = database.transaction(STORE, 'readwrite').objectStore(STORE);
    const saved = [...changed];
    for (const [path, isWhole] of saved) save(store, path, isWhole);
    changed.clear();
    return new Promise((resolve, reject) => {
      store.transaction.oncomplete = resolve;
      store.transaction.onabort = () => {
        saved.forEach(([path, isWhole]) => changed.set(path, isWhole || changed.get(path)));
        project.onFailure?.(store.transaction.error);
        reject(store.transaction.error);
      };
    });
  };

  const markChanged = (path, isWhole = false) => {
    if (path === '/' || REBUILT.test(path)) return;
    changed.set(path, isWhole || changed.get(path));
    timer ??= setTimeout(() => flush().catch(() => {}), Math.max(0, lastSave + SAVE_DELAY - Date.now()));
  };

  Object.assign(project, { flush, markChanged, forgetChanges });
  if (project.isNew) for (const name of fs.list('/')) markChanged(`/${name}`, true);
  return project;
}
