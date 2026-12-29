import os
import sys
import tarfile

BLOCK = tarfile.BLOCKSIZE
archive, stubs = sys.argv[1:]

wanted = {f'./opt/wasm/{os.path.relpath(os.path.join(parent, name), stubs)}': os.path.join(parent, name) for parent, _, names in os.walk(stubs) for name in names}
wanted = {path: source for path, source in wanted.items() if not os.path.islink(source)}

changes = []
with tarfile.open(archive, 'r:') as tar:
    for member in tar:
        if member.name not in wanted and f'./{member.name}' not in wanted:
            continue
        with open(wanted.pop(member.name, None) or wanted.pop(f'./{member.name}'), 'rb') as file:
            stub = file.read()
        blocks = -(-member.size // BLOCK)
        if -(-len(stub) // BLOCK) != blocks:
            sys.exit(f'{member.name} no longer fits: remove {archive} to make it again')
        member.size = len(stub)
        changes.append((member.offset, member.offset_data, member.tobuf(tar.format), stub.ljust(blocks * BLOCK, b'\0')))
if wanted:
    sys.exit(f'{", ".join(wanted)} missing: remove {archive} to make it again')
with open(archive, 'r+b') as file:
    for header, data, described, stub in changes:
        if len(described) != data - header:
            sys.exit('unexpected header')
        file.seek(header)
        file.write(described + stub)
