import assert from 'node:assert/strict';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const { directory, name } = workerData;
const ROUNDS = 100;

export default async function share(sqlite) {
  const { DatabaseSync } = sqlite.node();
  const database = new DatabaseSync(join(directory, 'shared.db'), { timeout: 20_000 });
  database.exec('create table if not exists counts(name text primary key, count integer) strict; create table if not exists total(id integer primary key, count integer)');
  database.exec('insert or ignore into total values(1, 0)');
  database.prepare('insert into counts values(?, 0)').run(name);
  const mine = database.prepare('update counts set count = count + 1 where name = ?');
  const read = database.prepare('select count from total');
  const write = database.prepare('update total set count = ?');
  for (let i = 0; i < ROUNDS; i++) {
    database.exec('begin immediate');
    write.run(read.get().count + 1);
    mine.run(name);
    database.exec('commit');
  }
  assert.equal(database.prepare('select count from counts where name = ?').get(name).count, ROUNDS);
  const { counts, total } = database.prepare('select (select sum(count) from counts) counts, (select count from total) total').get();
  assert.equal(counts, total);
  database.close();
  parentPort.postMessage({ name: `${name} wrote ${ROUNDS} times to a shared database` });
}
