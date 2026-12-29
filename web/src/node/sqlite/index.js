import { basename } from '@jspm/core/nodelibs/path';
import { createBetterSqlite3 } from './better-sqlite3.js';
import { Library } from './library.js';
import { createNodeSqlite } from './node-sqlite.js';
import { createSqlite3 } from './sqlite3.js';

const PREBUILT = /\/better-sqlite3\/prebuilds\/[^/]+\.node$/;

export function createSqlite(runtime) {
  const made = new Map();
  let library;
  const once = (create) => {
    if (!made.has(create)) made.set(create, create(library ??= new Library(runtime), runtime.timers));
    return made.get(create);
  };
  const addons = { 'better_sqlite3.node': createBetterSqlite3, 'node_sqlite3.node': createSqlite3 };
  return {
    node: () => once(createNodeSqlite),
    addon(filename) {
      const create = addons[PREBUILT.test(filename) ? 'better_sqlite3.node' : basename(filename)];
      return create && once(create);
    },
  };
}
