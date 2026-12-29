import { inspect, isDeepStrictEqual } from 'node:util';
import { parentPort } from 'node:worker_threads';
import * as reference from 'node:sqlite';

const outcome = async (run, sqlite, context) => {
  try {
    return { result: await run(sqlite, context) };
  } catch (error) {
    const { code, message, errcode, errstr } = error;
    return { type: error.constructor.name, code, message, errcode, errstr };
  }
};

const CASES = [
  ({ DatabaseSync }, on) => { on.db = new DatabaseSync(':memory:'); return [on.db.isOpen, on.db.isTransaction, on.db.location(), { ...on.db.limits }]; },
  (_, { db }) => db.exec('create table t(a integer primary key, b); create table other(x text, y real, z blob)'),
  (_, { db }) => db.exec('nope'),
  (_, { db }) => db.exec(3),
  (_, { db }) => db.prepare('insert into t(b) values(?)').run('x'),
  (_, { db }) => db.prepare('insert into t values(1, 2)').run(),
  (_, { db }) => db.prepare('select * from t').get(),
  (_, { db }) => db.prepare('select * from t where a = 9').get(),
  (_, { db }) => db.prepare('select * from t').all(),
  (_, { db }) => db.prepare('select ?, ? x').get(1),
  (_, { db }) => db.prepare('select ?').get(1, 2),
  (_, { db }) => db.prepare('select ? a, ? b, ? c, ? d, ? e').get(true, undefined, 1.5, 'é✓𝄞', new Uint8Array([1, 0, 255])),
  (_, { db }) => db.prepare('select ? a').get('long '.repeat(40_000)).a.length,
  (_, { db }) => db.prepare('select ? a').get('a\0b'),
  (_, { db }) => db.prepare('select ? a').get(new Uint8Array(200_000).fill(7)),
  (_, { db }) => db.prepare('select ?').get(Symbol('a')),
  (_, { db }) => db.prepare('select $a, :b').get({ a: 1, b: 2 }),
  (_, { db }) => db.prepare('select $a a').get({ a: 1, c: 2 }),
  (_, { db }) => db.prepare('select $a a', { allowUnknownNamedParameters: true }).get({ a: 1, c: 2 }),
  (_, { db }) => db.prepare('select ?1, $a a').get({ a: 1 }, 5),
  (_, { db }) => db.prepare('select $a, :a').get({ a: 1 }),
  (_, { db }) => db.prepare('select $a').get({ $a: 1 }),
  (_, { db }) => db.prepare('select 9007199254740993').get(),
  (_, { db }) => db.prepare('select 9007199254740993 a', { readBigInts: true }).get(),
  (_, { db }) => db.prepare('select 9007199254740991 a, -9007199254740991 b, 1e300 c').get(),
  (_, { db }) => db.prepare('select ? a').get(2n ** 70n),
  (_, { db }) => db.prepare('select ? a, typeof(?1) t', { readBigInts: true }).get(-(2n ** 63n)),
  (_, { db }) => db.prepare(''),
  (_, { db }) => db.prepare(1),
  (_, { db }) => db.prepare('select 1; select 2').all(),
  (_, { db }) => db.prepare("select b, x'00ff' z, a + 1, t.a from t").columns(),
  (_, { db }) => [...db.prepare('select * from t', { returnArrays: true }).iterate()],
  (_, { db }) => db.prepare('select 1').iterate().next(),
  (_, { db }) => { const each = db.prepare('select 1').iterate(); each.next(); return [each.next(), each.next()]; },
  (_, { db }) => { const statement = db.prepare('select ? a, $b'); return [statement.sourceSQL, statement.expandedSQL]; },
  (_, { db }) => { const statement = db.prepare('select ? a'); statement.get("it's"); return statement.expandedSQL; },
  (_, { db }) => { const statement = db.prepare('select * from t'); const first = statement.get(); db.exec('alter table t add column c default 4'); return [first, statement.get()]; },
  ({ DatabaseSync }) => new DatabaseSync(),
  ({ DatabaseSync }) => new DatabaseSync('/nope/x'),
  ({ DatabaseSync }) => new DatabaseSync('', { open: 1 }),
  ({ DatabaseSync }) => new DatabaseSync('a\0b'),
  ({ StatementSync }) => new StatementSync(),
  (_, { db }) => { db.function('add', (a, b) => a + b); return db.prepare('select add(1, 2) r, add(?, ?) s').get('a', 'b'); },
  (_, { db }) => db.prepare('select add(1) r').get(),
  (_, { db }) => { db.function('fails', () => { throw new TypeError('no'); }); return db.prepare('select fails()').get(); },
  (_, { db }) => db.exec('select fails()'),
  (_, { db }) => { db.function('object', () => ({})); return db.prepare('select object()').get(); },
  (_, { db }) => { db.function('later', async () => 1); return db.prepare('select later()').get(); },
  (_, { db }) => { db.function('large', () => 2n ** 80n); return db.prepare('select large()').get(); },
  (_, { db }) => { db.function('nothing', () => undefined); return db.prepare('select nothing() r').get(); },
  (_, { db }) => { db.function('kind', (a) => typeof a); return db.prepare('select kind(9007199254740993) r').get(); },
  (_, { db }) => { db.function('all_of', { varargs: true, useBigIntArguments: true, deterministic: true }, (...given) => given.map(String).join()); return db.prepare("select all_of(1, 2.5, 'x', null) r").get(); },
  (_, { db }) => db.function(1),
  (_, { db }) => db.function('a', 1),
  (_, { db }) => db.function('a', { varargs: 1 }, () => 1),
  (_, { db }) => { db.exec('insert into t(b) values(5), (7)'); db.aggregate('sums', { start: 0, step: (a, b) => a + b }); return db.prepare('select sums(a) r from t').get(); },
  (_, { db }) => { db.aggregate('joins', { start: () => [], step: (all, each) => { all.push(each); return all; }, result: (all) => all.join() }); return db.prepare('select joins(a) r, sums(a) s from t group by a > 1').all(); },
  (_, { db }) => { db.aggregate('moves', { start: 0, step: (a, b) => a + b, inverse: (a, b) => a - b }); return db.prepare('select moves(a) over (order by a rows between 1 preceding and current row) r from t').all(); },
  (_, { db }) => db.prepare('select joins(a) over (order by a) r from t').all(),
  (_, { db }) => db.aggregate('wrong', { step: 1 }),
  (_, { db }) => db.aggregate('wrong', { start: 0, step: (a, b) => a + b, inverse: 1 }),
  (_, { db }) => { db.aggregate('breaks', { start: 0, step: () => { throw new RangeError('at a step'); } }); return db.prepare('select breaks(a) from t').get(); },
  (_, { db }) => db.loadExtension('x'),
  (_, { db }) => db.enableLoadExtension(true),
  (_, { db }) => db.open(),
  (_, { db }) => db.enableDefensive(1),
  (_, { db }) => db.setAuthorizer(1),
  (_, { db }) => { const seen = []; db.setAuthorizer((...given) => { seen.push(given); return 0; }); db.prepare('select a from t'); db.setAuthorizer(null); return seen; },
  (_, { db }) => { db.setAuthorizer(() => 1); return db.exec('select 1'); },
  (_, { db }) => { db.setAuthorizer(() => 'x'); return db.exec('select 1'); },
  (_, { db }) => db.setAuthorizer(null),
  (_, { db }) => { const statement = db.prepare('select 1'); statement.setReturnArrays(true); return [statement.get(), statement.stat('run'), statement.resetStats(), statement.stat('run')]; },
  (_, { db }) => db.prepare('select 1').setReadBigInts(1),
  (_, { db }) => db.prepare('select 1').stat(),
  (_, { db }) => { const statement = db.prepare('select 1'); statement.close(); return statement.get(); },
  (_, { db }) => db.createSession({ table: 1 }),
  (_, { db }) => db.createSession(1),
  ({ DatabaseSync }, on) => {
    on.session = on.db.createSession();
    on.db.exec('insert into t(b) values(4); update t set b = 9 where a = 1');
    on.copy = new DatabaseSync(':memory:');
    on.copy.exec("create table t(a integer primary key, b, c default 4); insert into t(b) values('x')");
    return [on.session.changeset(), on.session.patchset(), on.copy.applyChangeset(on.session.changeset()), on.copy.prepare('select * from t').all()];
  },
  (_, { copy, session }) => copy.applyChangeset(session.changeset()),
  (_, { copy, session }) => { const kinds = []; return [copy.applyChangeset(session.changeset(), { onConflict: (kind) => { kinds.push(kind); return 0; } }), kinds]; },
  (_, { copy, session }) => copy.applyChangeset(session.changeset(), { filter: () => false }),
  (_, { copy }) => copy.applyChangeset(1),
  (_, { copy }) => copy.applyChangeset(new Uint8Array([1, 2, 3])),
  (_, { session }) => { session.close(); return session.close(); },
  (_, { session }) => session.changeset(),
  (_, { db, copy }) => { copy.deserialize(db.serialize()); return [copy.prepare('select * from t').all(), db.serialize().length]; },
  (_, { db }) => db.deserialize(new Uint8Array()),
  (_, { db }) => db.deserialize(1),
  (_, { db }) => { const store = db.createTagStore(2); return [store.get`select ${1} a`, store.all`select ${2} a`, store.run`select ${1} a`, [...store.iterate`select ${2} a`], store.size, store.capacity, store.db === db, store.clear(), store.size]; },
  (_, { db }) => { db.exec('begin'); const inside = db.isTransaction; db.exec('rollback'); return [inside, db.isTransaction]; },
  (_, { db }) => db.exec("create table child(p references t(a)); insert into child values(999)"),
  (_, { db }) => db.prepare('select "nothing"').get(),
  (_, { db }) => db.prepare("select date(0, 'unixepoch') d, json_extract('{\"a\":[1,2]}', '$.a[1]') j, round(pi(), 3) p").get(),
  (_, { db }) => { db.exec("create virtual table texts using fts5(body); insert into texts values('some words'), ('other words')"); return db.prepare("select body from texts where texts match 'some'").all(); },
  ({ backup }, { db }) => backup(db, 1),
  ({ backup }) => backup(1, 'x'),
  (_, { db }) => { db.close(); return db.close(); },
  (_, { db }) => db.prepare('select 1'),
  (_, { db }) => db.isTransaction,
  ({ backup }, { db }) => backup(db, 'x'),
  ({ constants }) => constants,
  ({ DatabaseSync }) => {
    const db = new DatabaseSync(':memory:');
    db.function('named', () => 'overwritten '.repeat(20));
    db.exec("create table texts as select named() a; insert into texts values('the statement after')");
    return db.prepare('select * from texts').all();
  },
];

export default async function compare(sqlite) {
  const contexts = [{}, {}];
  for (const run of CASES) {
    const [own, real] = [await outcome(run, sqlite.node(), contexts[0]), await outcome(run, reference, contexts[1])];
    const isSame = isDeepStrictEqual(own, real);
    if (!isSame) parentPort.postMessage({ name: String(run).replace(/^\(.*?\) => /, '').slice(0, 150), error: `\n  own:  ${inspect(own, { depth: 4 }).slice(0, 700)}\n  real: ${inspect(real, { depth: 4 }).slice(0, 700)}` });
  }
  parentPort.postMessage({ name: `node:sqlite, ${CASES.length} cases` });
}
