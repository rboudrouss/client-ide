import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { run, check } = await startVm({ out, packages: ['python3'], mounts: { '/mnt/guest': 'guest' } });

let failed = 0;
const report = (name, isRight, details = '') => {
  console.log(isRight ? 'ok  ' : 'FAIL', name, isRight ? '' : details);
  if (!isRight) failed++;
};

const PYTHON = '/opt/wasm/bin/python3';
const LOOK = `import os, stat, sys, time
KINDS = {stat.S_IFREG: 'regular file', stat.S_IFDIR: 'directory'}
for _ in range(3):
    for name in sys.argv[1:]:
        try: sys.stdout.write(open(name).read())
        except OSError: print('unreadable')
        try: s = os.stat(name)
        except OSError: print('missing')
        else: print(s.st_size if stat.S_ISREG(s.st_mode) else '-', '%o' % stat.S_IMODE(s.st_mode), KINDS[stat.S_IFMT(s.st_mode)], int(s.st_mtime))
`;
await check(`mkdir -p ~/files; cat > ~/files/look.py <<'EOF'\n${LOOK}EOF`);
const NATIVE_LOOK = `look() { ${PYTHON} ~/files/look.py "$@"; }`;
const REFERENCE = `look() { for _ in 1 2 3; do for f in "$@"; do cat $f 2> /dev/null || echo unreadable; stat -L -c "%s %a %F %Y" $f 2> /dev/null | sed "s/regular empty/regular/; s/^[0-9]* \\(.* directory\\)/- \\1/" | grep . || echo missing; done; done; }`;

const CASES = {
  'a file written again, of the same size': 'echo one > f; look f; echo two > f; look f; echo six > f; look f',
  'a file that grows, and is truncated': 'echo one > f; look f; echo two >> f; look f; truncate -s 2 f; look f; : > f; look f',
  'a file that is still open for writing': 'echo one > f; look f; exec 3>>f; look f; echo two >&3; look f; echo three >&3; look f; exec 3>&-; look f',
  'a file renamed while it is written': 'exec 3>f; echo one >&3; look f g; mv f g; look f g; echo two >&3; look f g; exec 3>&-; look f g',
  'a file that comes, goes and comes back': 'look f; echo one > f; look f; rm f; look f; echo two > f; look f',
  'a file replaced by another': 'echo one > f; look f; echo two > new; mv new f; look f new',
  'two files exchanged by a third name': 'echo one > f; echo two > g; look f g; mv f h; mv g f; mv h g; look f g h',
  'a directory that is renamed': 'mkdir a; echo one > a/f; look a/f b/f; mv a b; look a/f b/f; echo two > b/f; mv b a; look a/f b/f',
  'a directory replaced by another': 'mkdir a b; echo one > a/f; echo two > b/f; look a/f; mv a c; mv b a; look a/f c/f',
  'a symbolic link that changes': 'echo one > f; echo two > g; ln -s f l; look l; ln -sf g l; look l; rm g; look l',
  'a link to a directory that changes': 'mkdir a b; echo one > a/f; echo two > b/f; ln -s a l; look l/f l/../a/f; ln -sfn b l; look l/f',
  'a file with two names': 'echo one > f; look f; ln f g; look f g; echo two > g; look f g; rm g; look f',
  'rights that change': 'echo one > f; look f; chmod 000 f; look f; chmod 644 f; look f; mkdir a; echo two > a/f; look a/f; chmod 000 a; look a/f; chmod 755 a; look a/f',
  'times that change': 'echo one > f; look f; touch -d @978307200 f; look f; mkdir a; touch -d @978307200 a; look a',
  'a directory that gets files': 'mkdir a; touch -d @978307200 a; look a; mkdir a/b; touch -d @978307200 a; look a a/b; rmdir a/b; look a/b',
  'a file that root changes': 'sudo mkdir -p /usr/lib/seen; echo one | sudo tee /usr/lib/seen/f > /dev/null; look /usr/lib/seen/f; echo two | sudo tee /usr/lib/seen/f > /dev/null; look /usr/lib/seen/f; sudo chmod 600 /usr/lib/seen/f; look /usr/lib/seen/f; sudo rm -r /usr/lib/seen; look /usr/lib/seen/f',
  'a directory mounted over another': 'mkdir a b; echo one > a/f; echo two > b/f; look a/f; sudo mount --bind b a; look a/f; echo six > b/f; look a/f; sudo umount a; look a/f; sudo mount -t tmpfs none a; look a/f; echo ten | sudo tee a/f > /dev/null; look a/f; echo new | sudo tee a/f > /dev/null; look a/f; sudo umount a; look a/f',
};
const inPlace = (steps, place) => steps.replace(/look ([^;]*)/g, (_, names) => `look ${names.trim().split(' ').map((name) => (name[0] === '/' ? name : `${place}/${name}`)).join(' ')}`);
const isSmall = (line) => line.length < 50;
for (const [name, steps] of Object.entries(CASES)) {
  const answers = [];
  for (const look of [REFERENCE, NATIVE_LOOK]) {
    const { stdout, stderr } = await run(`${look}\nrm -rf ~/files/t; mkdir ~/files/t; cd ~/files/t; ${inPlace(steps, '$HOME/files/t')}; cd; sudo umount ~/files/t/a 2> /dev/null`);
    answers.push((stdout + stderr).replace(/ (\d{10})$/gm, (time) => (Number(time) > 1.1e9 ? ' now' : time)).split('\n').filter(isSmall).join('\n'));
  }
  report(name, answers[0] === answers[1] && answers[0].length > 20, `\n-- emulated\n${answers[0]}\n-- native\n${answers[1]}`);
}

const python = async (name, code, expected) => {
  const { stdout, stderr } = await run(`cd ~/files; rm -rf t; mkdir t; cd t; cat > ../code.py <<'EOF'\nimport os, subprocess, sys\nhere = os.getcwd()\nf = here + '/f'\ndef guest(command): subprocess.run(['/bin/sh', '-c', command], check=True)\nguest('echo one > f; echo two >> f')\nfor _ in range(3): open(f).read()\n${code}\nEOF\n${PYTHON} ../code.py`);
  report(name, stdout === expected, `\n${stdout}${stderr}`);
};
await python('names that are in the root and in the current directory', `os.makedirs('usr/lib/python-of-here')\nprint('python-of-here' in os.listdir('usr/lib'), os.path.exists('usr/lib/python-of-here'), os.path.exists('/usr/lib/python-of-here'), open('/usr/lib/os-release').read()[:5])`, 'True True False NAME=\n');
await python('a descriptor sees what is added to its file', `d = open(f, 'rb', buffering=0)\nprint(d.read())\nguest('echo three >> f')\nprint(d.read())\nos.unlink(f)\nprint(d.read(), d.seek(0), d.read(3))`, "b'one\\ntwo\\n'\nb'three\\n'\nb'' 0 b'one'\n");
await python('a descriptor of a deleted file goes on', `d = os.open(f, os.O_RDONLY)\nos.read(d, 4)\nos.unlink(f)\ne = os.dup(d)\nprint(os.read(e, 10), os.lseek(d, 0, 0), os.read(e, 3))`, "b'two\\n' 0 b'one'\n");
await python('a descriptor given to a program', `d = os.open(f, os.O_RDONLY)\nprint(os.read(d, 2))\nsys.stdout.flush()\nsubprocess.run(['/bin/cat'], stdin=d)\nsubprocess.run(['${PYTHON}', '-c', f'import os; print(os.lseek({d}, 0, 0), os.read({d}, 9))'], pass_fds=[d])`, "b'on'\ne\ntwo\n0 b'one\\ntwo\\n'\n");
await python('positions, sizes and the end of a file', `d = os.open(f, os.O_RDONLY)\nprint(os.lseek(d, -4, 2), os.read(d, 99), os.read(d, 9), os.pread(d, 3, 4), os.fstat(d).st_size, os.isatty(d), os.path.samestat(os.fstat(d), os.stat(f)))`, "4 b'two\\n' b'' b'two' 8 False True\n");
await python('threads that read the same descriptor', `import threading\nguest('seq 1 20000 > f')\nfor _ in range(3): open(f).read()\nd = os.open(f, os.O_RDONLY)\nparts = []\ndef go():\n    while part := os.read(d, 997): parts.append(len(part))\nall = [threading.Thread(target=go) for _ in range(4)]\n[t.start() for t in all]; [t.join() for t in all]\nprint(sum(parts), os.stat(f).st_size)`, '108894 108894\n');
await python('lists of directories', `os.makedirs('d/e')
for name in range(3000): open(f'd/{name}', 'w').close()
for _ in range(3): print(len(os.listdir(here + '/d')), len(set(os.listdir(here + '/d'))))
guest('rm d/7; touch d/x')
print(len(os.listdir(here + '/d')), '7' in os.listdir(here + '/d'), 'x' in os.listdir(here + '/d'))
kinds = {e.name: (e.is_dir(), e.stat().st_size) for e in os.scandir(here + '/d')}
print(kinds['e'][0], kinds['5'])`, '3001 3001\n3001 3001\n3001 3001\n3001 False True\nTrue (False, 0)\n');
await python('names in an open directory', `os.makedirs('d/e')
guest('echo in > d/e/g')
for _ in range(3): os.listdir(here + '/d')
d = os.open(here + '/d', os.O_RDONLY)
for _ in range(3): print(os.stat('e/g', dir_fd=d).st_size, os.read(os.open('e/g', os.O_RDONLY, dir_fd=d), 9), os.listdir(d))
os.rename('d', 'c'); os.mkdir('d')
print(os.stat('e/g', dir_fd=d).st_size, os.path.exists('d/e/g'), os.listdir(here + '/d'))
import shutil
shutil.rmtree(here + '/c')
print(os.path.exists(here + '/c'), sorted(os.listdir(here)))`, "3 b'in\\n' ['e']\n3 b'in\\n' ['e']\n3 b'in\\n' ['e']\n3 False []\nFalse ['d', 'f']\n");
await python('the first free standard descriptor', `os.close(0)\nprint(os.open(f, os.O_RDONLY), os.read(0, 3))\nos.close(0)\nos.dup2(os.open('/dev/null', os.O_RDONLY), 0)\nprint(os.open(f, os.O_RDONLY) > 2)`, "0 b'one'\nTrue\n");
await python('many open files', `import resource\nfiles = [open(f) for _ in range(600)]\nprint(sum(len(d.read()) for d in files), len({d.fileno() for d in files}))\n[d.close() for d in files]\nprint(open(f).read() == 'one\\ntwo\\n')`, '4800 600\nTrue\n');
await python('large reads and writes', `import fcntl, hashlib, threading
data = os.urandom(5_000_003)
d = os.open('large', os.O_RDWR | os.O_CREAT)
print(os.write(d, data), os.lseek(d, 0, 1), os.pread(d, 4_000_000, 999_999) == data[999_999:4_999_999], os.pwrite(d, data[:300_000], 1_000_000), os.lseek(d, 0, 1))
data = data[:1_000_000] + data[:300_000] + data[1_300_000:]
os.lseek(d, 0, 0)
whole = os.read(d, 9_000_000)
print(len(whole), whole == data, os.read(d, 9_000_000), subprocess.check_output(['/usr/bin/sha256sum', 'large'], text=True).split()[0] == hashlib.sha256(data).hexdigest())
parts = [bytearray(200_000), bytearray(1), bytearray(3_000_000)]
print(os.preadv(d, parts, 7), b''.join(parts) == data[7:3_200_008])
r, w = os.pipe()
got = []
def drain():
    while len(b''.join(got)) < len(data): got.append(os.read(r, 1 << 20))
t = threading.Thread(target=drain); t.start()
print(os.write(w, data)); t.join()
print(b''.join(got) == data)
fcntl.fcntl(w, fcntl.F_SETFL, os.O_NONBLOCK)
print(0 < os.write(w, data) < len(data))
os.write(w := os.open('ends', os.O_RDWR | os.O_CREAT | os.O_APPEND), data[:400_000]); os.write(w, data[:400_000])
print(os.fstat(w).st_size)`, `5000003 5000003 True 300000 5000003
5000003 True b'' True
3200001 True
5000003
True
True
800000
`);

if (failed) console.log(`${failed} failed`);
process.exit(failed ? 1 : 0);
