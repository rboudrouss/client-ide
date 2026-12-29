import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import * as reference from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

const { directory } = workerData;
const LONG_AGO = 60;
const at = (name) => join(directory, name);
const count = (database, table = 't') => database.prepare(`select count(*) count from ${table}`).get().count;
const fill = (database, rows, start = 0) => database.exec(`begin; with recursive n(i) as (select ${start} union all select i + 1 from n where i < ${start + rows - 1}) insert into t select i, hex(zeroblob(50)) || i from n; commit`);
function judged(name) {
  const database = new reference.DatabaseSync(at(name));
  assert.equal(database.prepare('pragma integrity_check').get().integrity_check, 'ok');
  return database;
}

const CASES = {
  'a database is written as the real library reads it': ({ DatabaseSync }) => {
    const own = new DatabaseSync(at('written.db'));
    own.exec('create table t(a integer primary key, b); create index by_b on t(b)');
    fill(own, 50_000);
    assert.equal(count(judged('written.db')), 50_000);
    own.exec('delete from t where a % 10; vacuum');
    const { size } = statSync(at('written.db'));
    assert.equal(size, own.prepare('select page_count * page_size size from pragma_page_count, pragma_page_size').get().size);
    assert.equal(count(judged('written.db')), 5_000);
    own.close();
    assert.equal(existsSync(at('written.db-journal')), false);
    assert.equal(count(new DatabaseSync(at('written.db'), { readOnly: true })), 5_000);
  },
  'what is not committed is not kept': ({ DatabaseSync }) => {
    const own = new DatabaseSync(at('undone.db'));
    own.exec('create table t(a, b); begin; insert into t values(1, 1)');
    assert.equal(count(own), 1);
    assert.equal(count(judged('undone.db')), 0);
    own.exec('rollback');
    assert.equal(count(own), 0);
    own.exec('begin; insert into t values(1, 1); savepoint s; insert into t values(2, 2); rollback to s; commit');
    assert.equal(count(judged('undone.db')), 1);
  },
  'changes made by others are seen': ({ DatabaseSync }) => {
    const own = new DatabaseSync(at('others.db'));
    own.exec('create table t(a, b)');
    const other = judged('others.db');
    other.exec("insert into t values(1, 'x')");
    assert.equal(count(own), 1);
    const second = new DatabaseSync(at('others.db'));
    second.exec("insert into t values(2, 'y')");
    assert.deepEqual([count(own), count(other)], [2, 2]);
  },
  'two connections exclude each other': ({ DatabaseSync }) => {
    const [first, second] = [new DatabaseSync(at('locked.db')), new DatabaseSync(at('locked.db'))];
    first.exec('create table t(a, b); begin immediate; insert into t values(1, 1)');
    assert.throws(() => second.exec('insert into t values(2, 2)'), { message: 'database is locked', errcode: 5 });
    first.exec('commit');
    second.exec('insert into t values(2, 2)');
    assert.equal(count(first), 2);
  },
  'an interrupted transaction is undone': ({ DatabaseSync }) => {
    const real = new reference.DatabaseSync(at('cut-source.db'));
    real.exec('create table t(a integer primary key, b); pragma cache_size = 5');
    fill(real, 20_000);
    real.exec("begin; update t set b = 'changed'");
    copyFileSync(at('cut-source.db'), at('cut.db'));
    copyFileSync(at('cut-source.db-journal'), at('cut.db-journal'));
    const then = Date.now() / 1000 - LONG_AGO;
    utimesSync(at('cut.db-journal'), then, then);
    const own = new DatabaseSync(at('cut.db'));
    assert.equal(own.prepare("select count(*) count from t where b = 'changed'").get().count, 0);
    assert.equal(count(own), 20_000);
    own.close();
    assert.equal(existsSync(at('cut.db-journal')), false);
    assert.equal(count(judged('cut.db')), 20_000);
  },
  'a write-ahead log left behind is read and completed': ({ DatabaseSync }) => {
    const real = new reference.DatabaseSync(at('log-source.db'));
    real.exec('pragma journal_mode = wal; create table t(a integer primary key, b)');
    fill(real, 2_000);
    copyFileSync(at('log-source.db'), at('log.db'));
    copyFileSync(at('log-source.db-wal'), at('log.db-wal'));
    const own = new DatabaseSync(at('log.db'));
    assert.equal(count(own), 2_000);
    fill(own, 1_000, 5_000);
    const second = new DatabaseSync(at('log.db'));
    assert.equal(count(second), 3_000);
    second.close();
    own.close();
    assert.equal(count(judged('log.db')), 3_000);
  },
  'a database in write-ahead mode without a log is written': ({ DatabaseSync }) => {
    const real = new reference.DatabaseSync(at('ahead.db'));
    real.exec('pragma journal_mode = wal; create table t(a, b)');
    real.close();
    const own = new DatabaseSync(at('ahead.db'));
    fill(own, 10);
    own.close();
    assert.equal(count(judged('ahead.db')), 10);
  },
  'a read-only file is not written': ({ DatabaseSync }) => {
    new reference.DatabaseSync(at('fixed.db')).exec('create table t(a, b)');
    chmodSync(at('fixed.db'), 0o400);
    const own = new DatabaseSync(at('fixed.db'));
    assert.equal(count(own), 0);
    assert.throws(() => own.exec('insert into t values(1, 1)'), { message: 'attempt to write a readonly database' });
  },
  'databases are attached and saved': async ({ DatabaseSync, backup }) => {
    const own = new DatabaseSync(at('main.db'));
    own.exec(`attach '${at('attached.db')}' as other; create table t(a, b); create table other.u(a); begin; insert into t values(1, 1); insert into u values(1); commit`);
    assert.deepEqual([count(judged('main.db')), count(judged('attached.db'), 'u')], [1, 1]);
    assert.equal(own.location('other'), at('attached.db'));
    fill(own, 5_000);
    await backup(own, at('saved.db'), { rate: 10 });
    assert.equal(count(judged('saved.db')), 5_001);
  },
  'what is not a database is refused': ({ DatabaseSync }) => {
    copyFileSync(import.meta.filename, at('text.db'));
    assert.throws(() => new DatabaseSync(at('text.db')).exec('select * from sqlite_master'), { message: 'file is not a database' });
    assert.throws(() => new DatabaseSync(directory), { message: 'unable to open database file' });
    assert.throws(() => new DatabaseSync(at('missing/a.db')), { message: 'unable to open database file' });
    assert.throws(() => new DatabaseSync(at('absent.db'), { readOnly: true }), { message: 'unable to open database file' });
  },
};

export default async function check(sqlite) {
  for (const [name, run] of Object.entries(CASES)) {
    try {
      await run(sqlite.node());
      parentPort.postMessage({ name });
    } catch (error) {
      parentPort.postMessage({ name, error });
    }
  }
}
