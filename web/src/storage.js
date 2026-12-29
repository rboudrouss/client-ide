export const [STORE, JOURNAL] = ['files', 'journal'];
const [WITH_FILES, WITH_JOURNAL] = [1, 2];

export const settled = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const DATABASE = 'client-ide';
const FIRST_PROJECT = 'project';
const databaseOf = (name) => (name === FIRST_PROJECT ? DATABASE : `${DATABASE}/${name}`);

export function openDatabase(name, version = WITH_FILES) {
  const request = indexedDB.open(name, version);
  request.onupgradeneeded = ({ oldVersion }) => {
    if (oldVersion < WITH_FILES) request.result.createObjectStore(STORE);
    if (version === WITH_JOURNAL) request.result.createObjectStore(JOURNAL, { autoIncrement: true });
  };
  return settled(request);
}

export const openProjectDatabase = (name) => openDatabase(databaseOf(name), WITH_JOURNAL);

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
