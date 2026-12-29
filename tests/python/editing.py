import os
import pty
import re
import select
import subprocess
import sys


def edit(program, *keys):
    controller, terminal = pty.openpty()
    process = subprocess.Popen([sys.executable, '-c', program], stdin=terminal, stdout=terminal, stderr=terminal, env={**os.environ, 'TERM': 'xterm'}, start_new_session=True)
    os.close(terminal)
    shown = ''

    def read_until(expected):
        nonlocal shown
        while not re.search(expected, shown, re.S):
            if not select.select([controller], [], [], 30)[0]:
                raise TimeoutError(f'{expected} in {shown!r}')
            shown += os.read(controller, 4096).decode()

    for key in keys:
        read_until(r'\? ')
        shown = ''
        os.write(controller, key.encode())
    read_until(r'<.*>')
    os.write(controller, b'\n')
    process.wait()
    os.close(controller)
    print(re.search(r'<(.*)>', shown, re.S)[1])


edit('import readline; line = input("? "); print(f"<{line}>"); input()', 'ac\x1bODb\n')
edit('import readline; lines = [input("? "), input("? ")]; print(f"<{lines}>"); input()', 'first\n', '\x1bOA\x7fT\n')
edit('''
import readline
readline.set_completer(lambda text, state: [word for word in ["hello", "help"] if word.startswith(text)][state:state + 1][0])
readline.parse_and_bind("tab: complete")
line = input("? ")
print(f"<{line}>")
input()
''', 'say hell\t\n')
edit('import readline; readline.add_history("before"); line = input("? "); print(f"<{line}{readline.get_current_history_length()}>"); input()', '\x1bOA\n')
