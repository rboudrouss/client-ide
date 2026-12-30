import os, subprocess, sys, threading, time

PLACE = '/opt/kept'
SIZE = 300_000


def as_root(script):
    subprocess.run(['sudo', 'sh', '-c', f'cd {PLACE}; {script}'], check=True)


def fill(letter, name):
    return f"head -c {SIZE} /dev/zero | tr '\\0' {letter} > {name}"


def seen(fd):
    return ''.join(sorted({chr(byte) for at in range(0, SIZE, 50_000) for byte in os.pread(fd, 40_000, at)}))


def is_right(name, found, expected):
    print('ok  ' if found == expected else 'FAIL', name, '' if found == expected else f'{found!r} instead of {expected!r}')
    return found == expected


subprocess.run(['sudo', 'sh', '-c', f'mkdir -p {PLACE}; chmod 755 {PLACE}'], check=True)
as_root(f"{fill('a', 'one')}; {fill('b', 'two')}")
results = []

first = os.open(f'{PLACE}/one', os.O_RDONLY)
results.append(is_right('a file of root', seen(first), 'a'))
results.append(is_right('read again', seen(first), 'a'))
results.append(is_right('its end', (len(os.pread(first, 100_000, SIZE - 10)), os.pread(first, 100_000, SIZE), os.pread(first, 100_000, SIZE * 2)), (10, b'', b'')))

as_root(f"{fill('c', 'new')}; mv new one")
results.append(is_right('replaced, for who has it open', seen(first), 'a'))
second = os.open(f'{PLACE}/one', os.O_RDONLY)
results.append(is_right('replaced, for who opens it', seen(second), 'c'))

as_root(fill('d', 'one'))
time.sleep(0.6)
results.append(is_right('written over', seen(second), 'd'))
as_root('head -c 100000 one > less; cat less > one')
time.sleep(0.6)
results.append(is_right('shortened', len(os.pread(second, SIZE, 50_000)), 50_000))


def another_with_the_number(fd):
    os.close(fd)
    assert os.open(f'{PLACE}/two', os.O_RDONLY) == fd


thread = threading.Thread(target=another_with_the_number, args=(first,))
thread.start()
thread.join()
results.append(is_right('a number that another thread closed and got again', seen(first), 'b'))
os.dup2(second, first)
results.append(is_right('a number given to another file', len(os.pread(first, SIZE, 50_000)), 50_000))

mine = '/tmp/kept-mine'
with open(mine, 'w') as file:
    file.write('e' * SIZE)
changing = os.open(mine, os.O_RDWR)
results.append(is_right("a file of the user's", seen(changing), 'e'))
os.pwrite(changing, b'f' * SIZE, 0)
results.append(is_right('changed', seen(changing), 'f'))

os.remove(mine)
subprocess.run(['sudo', 'rm', '-r', PLACE], check=True)
sys.exit(not all(results))
