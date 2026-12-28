import { openDatabase, settled, STORE } from './storage.js';

const database = openDatabase('client-ide-secrets');
const run = async (mode, action) => settled(action((await database).transaction(STORE, mode).objectStore(STORE)));

export const secrets = {
  type: 'persisted',
  get: (key) => run('readonly', (store) => store.get(key)),
  set: (key, value) => run('readwrite', (store) => store.put(value, key)),
  delete: (key) => run('readwrite', (store) => store.delete(key)),
  keys: () => run('readonly', (store) => store.getAllKeys()),
};

export function temporarySecrets() {
  const kept = new Map();
  return {
    type: 'in-memory',
    get: async (key) => kept.get(key),
    set: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    keys: async () => [...kept.keys()],
  };
}
