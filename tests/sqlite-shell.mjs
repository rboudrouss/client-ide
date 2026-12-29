import { deepStrictEqual } from 'node:assert';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const COMMANDS = [
  `sqlite3 a.db 'create table t(a, b); insert into t values(1, 2), (3, 4)'; sqlite3 -box a.db 'select * from t'; sqlite3 a.db .schema .dump`,
  `printf 'a,b\\n1,2\\n3,4\\n' > c.csv; sqlite3 a.db '.mode csv' '.import c.csv c' 'select sum(a) from c'; echo .tables | sqlite3 a.db`,
  `sqlite3 a.db '.shell echo shown' '.once |tr a-z A-Z' "select 'loud'"; sqlite3 a.db '.import "|seq 5" s' 'select count(*) from s'`,
  `sqlite3 b.db 'with recursive n(i) as (select 1 union all select i + 1 from n where i < 20000) select sum(i * i % 7) from n; create virtual table f using fts5(x); pragma integrity_check'`,
  `sqlite3 b.db "create table t(a); insert into t values(json('[1, 2]'))" '.backup c.db' && sqlite3 c.db 'select json_extract(a, "$[1]") from t'`,
  `sqlite3 b.db "select * from missing"; sqlite3 b.db "select edit('a', 'cat')"`,
  `sqlite3 b.db 'begin exclusive' ".shell sqlite3 b.db 'select 1 from t'"`,
];

const { vm, run } = await startVm({ out, packages: ['sqlite'] });
for (const command of COMMANDS) {
  const [real, own] = await Promise.all(['/usr/bin', '/opt/wasm/bin'].map(async (directory) => {
    const { stdout, stderr, exitCode } = await run(`mkdir -p /tmp/shell${directory} && cd /tmp/shell${directory} && export PATH=${directory}:/usr/bin:/bin && ${command}`);
    return { stdout, stderr, exitCode };
  }));
  deepStrictEqual(own, real, command);
}
await vm.stop();
console.log(`${COMMANDS.length} commands give the same results with both sqlite3`);
process.exit();
