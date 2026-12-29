import mmap, os, shutil, sqlite3, subprocess, sys, tempfile, threading
from pathlib import Path

work = Path('python')
work.mkdir()
(work / 'text').write_text('héllo\n' * 1000)
print(len((work / 'text').read_text()), (work / 'text').stat().st_size)

def write(number):
    os.makedirs(work / f'thread-{number}', exist_ok=True)
    for i in range(20):
        (work / f'thread-{number}' / str(i)).write_text(str(i * number))

threads = [threading.Thread(target=write, args=(number,)) for number in range(4)]
for thread in threads: thread.start()
for thread in threads: thread.join()
print(sorted(int(path.read_text()) for path in work.glob('thread-*/*'))[-3:])

database = sqlite3.connect(work / 'data.db')
database.execute('create table numbers (value)')
database.executemany('insert into numbers values (?)', ((i,) for i in range(1000)))
database.commit()
print(sqlite3.connect(work / 'data.db').execute('select sum(value) from numbers').fetchone())
database.close()

with open(work / 'text', 'rb') as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as mapped:
    print(len(mapped), mapped[:6])

with open(work / 'output', 'w') as file:
    print('before', file=file, flush=True)
    subprocess.run(['/bin/echo', 'from a child'], stdout=file, check=True)
    print('after', file=file)
print((work / 'output').read_text().split('\n'))
with open(work / 'text') as file:
    print(subprocess.run(['wc', '-l'], stdin=file, capture_output=True, text=True).stdout.strip())
    file.seek(0)
    print(subprocess.run(['/bin/cat'], stdin=file, capture_output=True, text=True).stdout[:5])

os.chdir(work)
print(Path('text').exists(), os.getcwd().endswith('/python'), os.path.exists('../python/text'))
with open('text', 'r+') as file:
    file.seek(0, os.SEEK_END)
    print(file.tell())
    file.truncate(3)
os.replace('text', 'moved')
os.utime('moved', (1, 2))
print(os.stat('moved').st_mtime, os.path.getsize('moved'), os.access('moved', os.W_OK), os.access('moved', os.X_OK))
with tempfile.NamedTemporaryFile(dir='.', delete=False) as file:
    file.write(b'temporary')
shutil.copy2(file.name, 'copy')
print(Path('copy').read_bytes(), oct(os.stat('copy').st_mode))
os.symlink('copy', 'link')
print(os.readlink('link'), os.path.realpath('link').endswith('/python/copy'), os.path.islink('link'))
for wrong in (lambda: open('missing'), lambda: os.mkdir('copy'), lambda: os.rmdir('thread-1'), lambda: os.listdir('copy'), lambda: open('thread-1', 'w'), lambda: open('copy/x', 'w')):
    try:
        wrong()
    except OSError as error:
        print(type(error).__name__, error.errno)
descriptor = os.dup(os.open('copy', os.O_RDONLY))
print(os.read(descriptor, 4), os.lseek(descriptor, 0, os.SEEK_CUR))
os.chdir('..')
shutil.rmtree('python')
print(os.path.exists('python'), sorted(os.listdir('.')))
