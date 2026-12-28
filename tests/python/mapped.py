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
