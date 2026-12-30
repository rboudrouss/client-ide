import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { startVm } from '../vm/vm.mjs';
import { inodeInMemory } from '../web/src/machine/inodes.js';
import { ProgramFiles } from '../web/src/machine/program-files.js';
import { SeenByMachine } from '../web/src/machine/seen.js';

const UNTIL_FORGOTTEN = 1600;
const [out, programs] = process.argv.slice(2);
const { MemoryFs } = await import(join(out, '../src/unkernel/js/core/memfs.ts'));
const projects = [];
const files = new ProgramFiles(projects);
let isDirect = true;
const { vm, run, check } = await startVm({
  out,
  packages: ['python3', 'git'],
  mounts: { '/mnt/tests': programs },
  files: { roots: () => (isDirect ? files.roots() : []), open: files.open },
});
const { stdout: user } = await check('echo $HOME');
const root = `${user.trim()}/project`;
const fs = new MemoryFs({ 'words.txt': 'one\ntwo\nthree\n', src: { 'main.c': 'int main(void) { return 0; }\n' } });
const seen = new SeenByMachine(fs);
await vm.mount(root, seen);
const { stdout: device } = await check(`stat -c %d ${root}`);
projects.push({ root, fs, seen, device: Number(device) });

let failed = 0;
const report = (name, isRight, details = '') => {
  console.log(isRight ? 'ok  ' : 'FAIL', name, isRight ? '' : details);
  if (!isRight) failed++;
};

const NATIVE = '/opt/wasm/bin/busybox-wasm';
await check(`mkdir /tmp/native; cd /tmp/native; for name in $(${NATIVE} --list); do ln -s ${NATIVE} $name; done`);
const native = 'export PATH=/tmp/native:$PATH';

const COMMANDS = [
  'cat words.txt; cat < words.txt; cat nothing; cat src; cat words.txt/x',
  'cp words.txt copy.txt && cat copy.txt && cp -r src copied && find copied -type f | sort && rm -r copied && ls',
  'cp -a src kept && find kept -exec stat -c "%a %n %s %F" {} + && du -s kept && rm -rf kept && find . | sort',
  'mkdir -p a/b/c && find a -type d && cp -r a d && find d | sort && rm -r a d; mkdir src; rm src; mkdir x/y',
  'ln -s ../words.txt src/link && cat src/link && find . -type l && sed -i s/one/ONE/ src/link && cat src/link; rm src/link; cat words.txt; sed -i s/ONE/one/ words.txt',
  'sort words.txt > sorted; cat sorted; sort -o sorted words.txt; cmp sorted words.txt; rm sorted',
  'seq 20000 > numbers; split -l 5000 numbers part-; wc -l part-*; cat part-* | cmp - numbers; rm part-* numbers',
  'tar -cf all.tar words.txt src && tar -tf all.tar && mkdir out && tar -xf all.tar -C out && find out | sort && rm -r out all.tar',
  'cp words.txt "with space é" && find . -name "with*" | sort && rm with*',
  'cd src && cat ../words.txt ./main.c ../src/../words.txt && cp ../words.txt . && cat words.txt && rm words.txt',
  'gzip -k words.txt && gunzip -c words.txt.gz && rm words.txt.gz; gzip nothing',
  'awk "{ print > (\\$0 \\".out\\") } END { close(\\"one.out\\"); while ((getline line < \\"one.out\\") > 0) print line }" words.txt; cat *.out; rm *.out',
  'chmod 444 words.txt; sed -i s/two/TWO/ words.txt; cat words.txt; cp src/main.c words.txt; chmod 644 words.txt; printf "one\\ntwo\\nthree\\n" > words.txt; find . -perm 644',
  'mkdir locked && chmod 555 locked && cp words.txt locked/; rm -rf locked; ls -a',
  'find . -newer words.txt; grep -rn three .; grep -c o words.txt src/main.c; md5sum words.txt | md5sum -c; tac words.txt | head -1',
  'ln words.txt second && echo four >> second && cat words.txt && stat -c "%h %s" words.txt second && ln words.txt second; ln src third; ln nothing third; rm second && stat -c %h words.txt; printf "one\\ntwo\\nthree\\n" > words.txt',
  'umask 077; cp words.txt private; tar -cf private.tar words.txt; find . -name "private*" -perm 600 | sort; rm private*',
];
const results = async (command, isNative) => {
  isDirect = isNative;
  const start = performance.now();
  const { stdout, stderr, exitCode } = await run(`cd ${root}; ${isNative ? native : ''}\n${command}`);
  return { text: JSON.stringify([stdout, stderr, exitCode], null, 1), time: Math.round(performance.now() - start) };
};
for (const command of COMMANDS) {
  const linux = await results(command, false);
  await setTimeout(UNTIL_FORGOTTEN);
  const page = await results(command, true);
  report(`${command.slice(0, 90)} (${linux.time} ms emulated, ${page.time} ms native)`, linux.text === page.text, `\n${linux.text}\n${page.text}`);
}
isDirect = true;

const PROGRAMS = {
  'python and its files': [`/usr/bin/python3`, '/opt/wasm/bin/python3', (python) => `${python} /tmp/files.py`],
  'git': ['/usr/bin/git', '/opt/wasm/bin/git', (git) => `
    export GIT_AUTHOR_DATE='2026-01-01T00:00:00Z' GIT_COMMITTER_DATE='2026-01-01T00:00:00Z'
    git() { ${git} -c user.name=a -c user.email=a@b -c init.defaultBranch=main "$@"; }
    git init -q repository && cd repository && cp ../words.txt . && mkdir deep && cp ../src/main.c deep/ && git add . && git commit -qm first
    git status --short; echo changed >> words.txt; git diff | tail -3; git checkout -q -b other; git commit -qam second; git checkout -q main; cat words.txt
    git merge -q other; git log --format='%h %s'; git stash list; echo more > deep/more; git stash -q -u; ls deep; git stash pop -q; ls deep
    git rm -q deep/main.c; git mv words.txt renamed.txt; git status --short; git gc -q; git fsck; git ls-files; cd ..; git clone -q repository copy; ls -a copy; rm -rf repository copy`],
};
await vm.exec('sh', ['-c', 'cat > /tmp/files.py'], { input: await readFile(new URL('files.py', import.meta.url), 'utf8') });
for (const [name, [emulated, native, command]] of Object.entries(PROGRAMS)) {
  const linux = await results(command(emulated), false);
  await setTimeout(UNTIL_FORGOTTEN);
  const page = await results(command(native), true);
  report(`${name} (${linux.time} ms emulated, ${page.time} ms native)`, linux.text === page.text, `\n${linux.text}\n${page.text}`);
}

const CONSISTENCY = [
  ['a file looked for, then made', '[ -e new ] || /tmp/native/cp words.txt new; cat new; /tmp/native/rm new; [ -e new ] || echo gone', 'one\ntwo\nthree\ngone\n'],
  ['a file read, then changed', 'echo first > changing; cat changing; /tmp/native/sed -i s/first/second/ changing; cat changing; rm changing', 'first\nsecond\n'],
  ['the same after the kernel has forgotten', 'echo first > changing; cat changing; sleep 1.6; /tmp/native/sed -i s/first/other/ changing; cat changing; /tmp/native/rm changing; cat changing 2>&1', 'first\nother\n' + "cat: can't open 'changing': No such file or directory\n"],
  ['a directory replaced', 'mkdir d; echo 1 > d/f; cat d/f; sleep 1.6; /tmp/native/rm -r d; /tmp/native/mkdir d 2>/dev/null || mkdir d; ls d; rmdir d', '1\n'],
  ['an open file that is removed', 'exec 3< words.txt; /tmp/native/cp words.txt kept; /tmp/native/rm words.txt; cat <&3; /tmp/native/cp kept words.txt; rm kept', 'one\ntwo\nthree\n'],
  ['a file renamed while it is written', `/tmp/native/awk 'BEGIN { print "first" > "a"; fflush(); system("mv a b"); print "second" > "a"; close("a"); while ((getline line < "b") > 0) print line }'; rm b`, 'first\nsecond\n'],
  ['a file seen while it grows', `(for i in 1 2 3; do echo $i; sleep 0.3; done) | /tmp/native/awk '{ print > "grown"; fflush() }' & sleep 0.5; cat grown > early; wait; cat early | wc -l; cat grown; rm grown early`, '2\n1\n2\n3\n'],
];
for (const [name, command, expected] of CONSISTENCY) {
  const { stdout, stderr } = await run(`cd ${root}; ${command}`);
  report(name, stdout === expected, `\n${JSON.stringify(stdout + stderr)}`);
}

const { stdout: numbers } = await check(`cd ${root}; ${native}; stat -c "%i %d" . src words.txt; /opt/wasm/bin/python3 -c "import os
for name in ('.', 'src', 'words.txt'): print(os.stat(name).st_ino, os.stat(name).st_dev)
for entry in sorted(os.scandir('.'), key=lambda entry: entry.name): print(entry.inode() == os.stat(entry.name).st_ino)"`);
const lines = numbers.trim().split('\n');
report('files have the same numbers', lines.slice(0, 3).join() === lines.slice(3, 6).join() && lines.slice(6).every((line) => line === 'True'), numbers);
report('the inodes are those of the memory', inodeInMemory(BigInt(lines[2].split(' ')[0])) === fs.stat('/words.txt').ino && inodeInMemory(BigInt(lines[0].split(' ')[0])) === fs.stat('/').ino);

const { mayChange } = seen;
for (const refused of [0, 0.3]) {
  seen.mayChange = (path) => mayChange(path) && Math.random() >= refused;
  const { stdout, stderr } = await run(`mkdir ${root}/threads; cd ${root}/threads; /mnt/tests/files-of-threads; ls`);
  report(`threads and their files, ${refused * 100} % of the changes left to Linux`, stdout === '0 failures\n', `\n${stdout}${stderr}`);
}

await vm.exit?.();
process.exit(failed ? 1 : 0);
