import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { vm, run, check } = await startVm({ out, packages: ['musl-dev', 'linux-headers'] });
await check(`
  mkdir /tmp/native && cd /tmp/native
  applets=$(/opt/wasm/bin/busybox-wasm --list)
  for name in $applets; do ln -s /opt/wasm/bin/busybox-wasm $name; done
  test -L grep
  mkdir /tmp/work && cd /tmp/work
  seq 20000 > numbers
  awk 'BEGIN { srand(1); for (i = 0; i < 20000; i++) print int(rand() * 1000), "word" i % 97, rand() }' > words
  sed 's/word1/WORD/' words > changed
  tar -cf headers.tar /usr/include
  head -c 300000 /bin/busybox > binary
  gzip -c words > words.gz
`);

const COMMANDS = [
  `awk '{ s += $1; n[$2]++ } END { print s; for (w in n) print w, n[w] | "sort" }' words`,
  `awk -F'[ .]' 'NR % 1000 == 0 { gsub(/o/, "0"); printf "%5d|%-10s|%.3f\\n", $1, toupper($2), $3 / 7 }' words`,
  `awk 'BEGIN { while (("ls /usr/include" | getline line) > 0) n++; print n; system("echo from a child"); print ENVIRON["HOME"], substr("hello", 2, 3), 1e6, 0.1 + 0.2 }'`,
  'bzip2 -c words',
  'cmp words changed',
  'comm -12 numbers numbers',
  `cut -d ' ' -f 2- words`,
  'diff words changed',
  'diff -u words changed',
  'fold -w 20 words',
  `grep -c 'word9[0-9]' words`,
  `grep -rn 'define _POSIX' /usr/include`,
  `grep -E -o '[0-9]+$' words`,
  'grep -v word words',
  'grep nothing-of-the-sort words',
  'grep word no-such-file',
  'gunzip -c words.gz',
  'zcat words.gz',
  'nl numbers',
  'od -c binary',
  'od -A x -t x1 binary',
  `sed -n '/word5 /{s/ /-/g;p}' words`,
  `sed -E 's/([0-9]+) (word[0-9]+)/\\2 \\1/;10q' words`,
  'sort words',
  'sort -n -r words',
  'sort -k 2,2 -k 1n -u words',
  'strings binary',
  `cut -d ' ' -f 2 words | sort | uniq -c`,
  'wc words numbers binary',
  'xxd binary',
  'hexdump -C binary',
  'rev words',
  'expand -t 4 headers.tar',
  'xz -dc no-such-file',
  'cp words edited && sed -i s/word/WORD/ edited && cat edited',
  'gzip -kf words && gunzip -c words.gz',
];

let failures = 0;
for (const command of COMMANDS) {
  const [emulated, native] = [await run(`cd /tmp/work; ${command}`), await run(`cd /tmp/work; export PATH=/tmp/native:$PATH; ${command}`)];
  const isSame = ['exitCode', 'stdout', 'stderr'].every((part) => emulated[part] === native[part]);
  if (!isSame) failures++;
  console.log(`${isSame ? 'ok  ' : 'FAIL'} ${command} (${emulated.ms.toFixed()} ms emulated, ${native.ms.toFixed()} ms native)`);
  if (!isSame) for (const { exitCode, stdout, stderr } of [emulated, native]) console.log(`exit ${exitCode}, ${stdout.length} bytes: ${JSON.stringify(stdout.slice(0, 200))} ${stderr.slice(0, 200)}`);
}
await vm.stop();
process.exit(failures ? 1 : 0);
