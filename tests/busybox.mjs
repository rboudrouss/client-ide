import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { vm, run, check } = await startVm({ out, packages: ['musl-dev', 'linux-headers', 'zip'] });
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
  (cd /usr/include && zip -qr /tmp/work/headers.zip arpa net stdio.h)
  mkdir /tmp/emulated && ln -s /bin/busybox /tmp/emulated/unzip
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
  'gzip -c words | head -c 3000 > cut.gz; gunzip -c cut.gz | md5sum; gunzip -t cut.gz; bzcat cut.gz; tar -xzf cut.gz 2>&1 | tail -n 1; test 1 -eq x; test a -foo b; echo $?',
  'rm -r copied; cp -r /usr/include copied && find copied | sort | head -500 && du -s copied && rm -rf copied && ls copied',
  'cp -a /usr/include kept && stat -c "%a %y %n" kept/linux/a* && rm -r kept',
  'mkdir -p made/deep && ln -s made link && rm -rf link && ls -d made && rm made; rm -f nothing && rm -rf made nothing && rm nothing',
  'cp words changed made; cp -v words a-copy; cp -n changed a-copy && cmp words a-copy; cp nothing here',
  'find /usr/include -name "*.h" -size +20k -exec wc -c {} + | sort',
  `find /usr/include/linux -maxdepth 1 -type f -name 'a*' -exec echo "<{}>" \\; | sort`,
  'find /usr/include -type d -empty; find . -newer numbers -name words -print0 | xxd',
  'find /usr/include \\( -name a* -o -path "*asm*" \\) -prune -o -type d -print | sort',
  'du -h -d 1 /usr/include | sort -k 2',
  'tar -czf - -C /usr include | tar -xzf - -C /tmp/work && diff -r /usr/include include && rm -rf include',
  'unzip -q headers.zip -d unzipped && find unzipped | sort && diff -r unzipped/net /usr/include/net && unzip -l headers.zip | tail -1; unzip -p headers.zip stdio.h | md5sum; unzip -q -o headers.zip stdio.h && rm -r unzipped stdio.h; unzip nothing',
  'tar -tvf headers.tar | sort | tail -5; tar -xOf headers.tar usr/include/stdio.h | md5sum',
  'tar -cf - words numbers | sha1sum; tar -xf nothing.tar',
  'md5sum words numbers | tee sums; md5sum -c sums; sha1sum binary; sha256sum binary; sha512sum binary; sha3sum binary',
  'cksum binary; base64 binary | base64 -d | cmp - binary; base64 -w 30 words | head -3',
  'tr a-z A-Z < words | tail -3; tr -d "[:digit:]" < words | sort -u; tr -s 0-9 < numbers | tail -2',
  'tac numbers | head -3; paste -d , numbers numbers | tail -2; split -l 7000 numbers part- && wc -l part-* && rm part-*',
  '{ cp; tar; find /nothing; rm; tr; du nothing; split nothing; } 2>&1 | grep -v ^BusyBox',
  ...['cp', 'rm', 'find', 'du', 'tar', 'tr', 'md5sum', 'sha256sum', 'unzip', 'split', 'base64', 'shuf'].map((name) => `${name} --help 2>&1 | tail -n +2`),
];

let failures = 0;
for (const command of COMMANDS) {
  const [emulated, native] = [await run(`cd /tmp/work; export PATH=/tmp/emulated:$PATH; ${command}`), await run(`cd /tmp/work; export PATH=/tmp/native:$PATH; ${command}`)];
  const isSame = ['exitCode', 'stdout', 'stderr'].every((part) => emulated[part] === native[part]);
  if (!isSame) failures++;
  console.log(`${isSame ? 'ok  ' : 'FAIL'} ${command} (${emulated.ms.toFixed()} ms emulated, ${native.ms.toFixed()} ms native)`);
  if (!isSame) for (const { exitCode, stdout, stderr } of [emulated, native]) console.log(`exit ${exitCode}, ${stdout.length} bytes: ${JSON.stringify(stdout.slice(0, 200))} ${stderr.slice(0, 200)}`);
}
await vm.stop();
process.exit(failures ? 1 : 0);
