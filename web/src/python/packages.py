import glob
import json
import os
import re
import sys

LARGEST_FILE = 1 << 20
LARGEST_TOTAL = 40 << 20
SKIPPED = {'__pycache__', 'tests', 'test'}
IMPORTED = re.compile(r'^(?:from|import)\s+([A-Za-z_]\w*)', re.M)



def directories_of_packages():
    installed = [path for path in sys.path if path.endswith('site-packages')]
    for environment in ('.venv', 'venv'):
        if os.path.exists(f'{environment}/pyvenv.cfg'):
            with open(f'{environment}/pyvenv.cfg') as file:
                sees_installed = re.search(r'^include-system-site-packages\s*=\s*true', file.read(), re.M | re.I)
            return [os.path.abspath(path) for path in glob.glob(f'{environment}/lib/python3*/site-packages')] + (installed if sees_installed else [])
    return installed


directories = directories_of_packages()
wanted, seen, found, files, total = sys.argv[1:], set(sys.stdlib_module_names), [], {}, 0


def paths_of(name):
    for directory in directories:
        for base in (f'{directory}/{name}-stubs', f'{directory}/{name}'):
            for parent, children, names in os.walk(base):
                children[:] = [child for child in children if child not in SKIPPED]
                yield from (f'{parent}/{file}' for file in names if file.endswith(('.py', '.pyi', 'py.typed')))
        yield from (path for path in (f'{directory}/{name}.py', f'{directory}/{name}.pyi') if os.path.exists(path))


while wanted:
    name = wanted.pop(0)
    if name in seen:
        continue
    seen.add(name)
    for path in paths_of(name):
        size = os.path.getsize(path)
        if size > LARGEST_FILE or total + size > LARGEST_TOTAL:
            continue
        with open(path, encoding='utf-8', errors='replace') as file:
            files[path] = file.read()
        total += size
        wanted.extend(IMPORTED.findall(files[path]))
        if found[-1:] != [name]:
            found.append(name)
json.dump({'directories': directories, 'found': found, 'files': files}, sys.stdout)
