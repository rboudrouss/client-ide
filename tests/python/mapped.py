import mmap
import os
import re

with open('/usr/include/stdio.h' if os.path.exists('/usr/include/stdio.h') else '/etc/services', 'rb') as file:
    for access in mmap.ACCESS_READ, mmap.ACCESS_COPY:
        with mmap.mmap(file.fileno(), 0, access=access) as mapped:
            print(len(mapped), mapped[:20], mapped[3], mapped.find(b'e'), mapped.rfind(b'e'), mapped.readline(), mapped.tell())
            print(mapped.seek(-5, os.SEEK_END), mapped.read(), mapped.read(), mapped.size(), b'the' in mapped, b'e' in mapped, next(iter(mapped)))
            print(len(re.findall(rb'\w+', mapped)), sum(memoryview(mapped)))
            try:
                mapped[0:3] = b'abc'
                print(mapped[:5])
            except TypeError as error:
                print(error)
        print(mapped.closed)
    try:
        mmap.mmap(file.fileno(), 10**9, access=mmap.ACCESS_READ)
    except ValueError as error:
        print(error)

anonymous = mmap.mmap(-1, 100)
print(anonymous.write(b'hello'), anonymous.tell(), anonymous[:6], anonymous.seek(0), anonymous.read_byte())
anonymous.move(10, 0, 5)
print(anonymous[8:16])

with open('/tmp/mapped', 'wb') as file:
    file.write(b'.' * 10000)
with open('/tmp/mapped', 'r+b') as file:
    mapped = mmap.mmap(file.fileno(), 0)
    offset = mmap.mmap(file.fileno(), 100, offset=mmap.ALLOCATIONGRANULARITY)
mapped[:5] = b'first'
mapped.flush()
offset[-4:] = b'last'
offset.close()
view = memoryview(mapped)
view[-3:] = b'end'
with open('/tmp/mapped', 'rb') as file:
    content = file.read()
    print(content[:8], content[4190:4200], len(content))
try:
    mapped.close()
except BufferError as error:
    print(error)
view.release()
del view, mapped
with open('/tmp/mapped', 'rb') as file:
    print(file.read()[-5:])
