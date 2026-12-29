import json
import pathlib
import shutil
import subprocess
import sys

built, libraries, package = sys.argv[1:]
described = subprocess.run([sys.executable, '-m', 'mesonbuild.mesonmain', 'introspect', '--installed', built], check=True, capture_output=True, text=True).stdout
for source, installed in json.loads(described).items():
    if not source.endswith('.so'):
        continue
    directory, name = pathlib.Path(installed).parent, pathlib.Path(source).name
    if name.startswith('lib'):
        target = pathlib.Path(libraries, name)
    else:
        parts = directory.parts
        start = next(index for index, part in enumerate(parts) if part.endswith('-packages')) + 1
        target = pathlib.Path(libraries, package, *parts[start:], name.partition('.')[0] + '.so')
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(source, target)
