"""Files mapped as a copy, whose changes go back to the file when it is flushed or closed: WebAssembly's memory cannot show a file."""

import atexit
import errno
import os
import weakref

ACCESS_DEFAULT, ACCESS_READ, ACCESS_WRITE, ACCESS_COPY = 0, 1, 2, 3
MAP_SHARED, MAP_PRIVATE, MAP_ANON, MAP_ANONYMOUS = 1, 2, 32, 32
PROT_READ, PROT_WRITE, PROT_EXEC = 1, 2, 4
MADV_NORMAL, MADV_RANDOM, MADV_SEQUENTIAL, MADV_WILLNEED, MADV_DONTNEED = 0, 1, 2, 3, 4
PAGESIZE = ALLOCATIONGRANULARITY = 4096
error = OSError

_written_back = weakref.WeakSet()


class mmap:
    _view = _content = _saved = None

    def __init__(self, fileno, length, flags=MAP_SHARED, prot=PROT_READ | PROT_WRITE, access=ACCESS_DEFAULT, offset=0, *, trackfd=True):
        if length < 0 or offset < 0:
            raise OverflowError('memory mapped length and offset must be positive')
        if access != ACCESS_DEFAULT:
            prot = PROT_READ if access == ACCESS_READ else PROT_READ | PROT_WRITE
            flags = MAP_PRIVATE if access == ACCESS_COPY else MAP_SHARED
        self._fileno = -1 if flags & MAP_ANONYMOUS else fileno
        self._position = 0
        self._can_write = bool(prot & PROT_WRITE)
        if self._fileno == -1:
            if not length:
                raise OSError(errno.EINVAL, 'Invalid argument')
            self._content = bytearray(length)
        else:
            size = os.fstat(fileno).st_size
            if not length and offset >= size:
                raise ValueError('cannot mmap an empty file' if not size else 'mmap offset is greater than file size')
            if offset + length > size:
                raise ValueError('mmap length is greater than file size')
            self._content = self._read(length or size - offset, offset)
            if self._can_write and flags & MAP_SHARED:
                self._fileno = os.dup(fileno)
                self._offset = offset
                self._saved = bytearray(self._content)
                _written_back.add(self)
        view = memoryview(self._content)
        self._view = view if self._can_write else view.toreadonly()

    def _read(self, length, offset):
        content = bytearray(length)
        done = 0
        while done < length and (count := os.preadv(self._fileno, [memoryview(content)[done:]], offset + done)):
            done += count
        return content

    def _open(self):
        if self._view is None:
            raise ValueError('mmap closed or invalid')
        return self._content

    def __buffer__(self, flags):
        self._open()
        return self._view[:]

    def __len__(self):
        return len(self._open())

    def __getitem__(self, key):
        found = self._open()[key]
        return found if isinstance(found, int) else bytes(found)

    def __setitem__(self, key, value):
        self._open()
        if not self._can_write:
            raise TypeError("mmap can't modify a readonly memory map.")
        self._view[key] = value

    def __iter__(self):
        return (bytes([byte]) for byte in self._open())

    def __enter__(self):
        self._open()
        return self

    def __exit__(self, *_):
        self.close()

    @property
    def closed(self):
        return self._view is None

    def close(self):
        if self._view is None:
            return
        self._write_back()
        self._view.release()
        try:
            self._content.clear()
        except BufferError:
            view = memoryview(self._content)
            self._view = view if self._can_write else view.toreadonly()
            raise BufferError('cannot close exported pointers exist') from None
        if self._saved is not None:
            _written_back.discard(self)
            os.close(self._fileno)
            self._fileno = -1
        self._view = self._content = self._saved = None

    def __del__(self):
        try:
            self.close()
        except BufferError:
            pass

    def _write_back(self):
        if self._saved is None or self._content == self._saved:
            return
        for start in range(0, len(self._content), PAGESIZE):
            page = self._content[start:start + PAGESIZE]
            if page == self._saved[start:start + PAGESIZE]:
                continue
            done = 0
            while done < len(page):
                done += os.pwrite(self._fileno, page[done:], self._offset + start + done)
            self._saved[start:start + PAGESIZE] = page

    def find(self, sub, start=None, end=None):
        return self._open().find(sub, self._position if start is None else start, end)

    def rfind(self, sub, start=None, end=None):
        return self._open().rfind(sub, self._position if start is None else start, end)

    def flush(self, offset=0, size=0, **_):
        self._open()
        self._write_back()

    def madvise(self, option, start=0, length=0):
        self._open()

    def seekable(self):
        return True

    def seek(self, pos, whence=os.SEEK_SET):
        target = pos + (0, self._position, len(self))[whence]
        if not 0 <= target <= len(self):
            raise ValueError('seek out of range')
        self._position = target
        return target

    def tell(self):
        self._open()
        return self._position

    def size(self):
        return len(self) if self._fileno == -1 else os.fstat(self._fileno).st_size

    def read(self, n=None):
        content = self._open()
        end = len(content) if n is None or n < 0 else self._position + n
        data = bytes(content[self._position:end])
        self._position += len(data)
        return data

    def read_byte(self):
        if self._position >= len(self):
            raise ValueError('read byte out of range')
        return self.read(1)[0]

    def readline(self):
        end = self._open().find(b'\n', self._position)
        return self.read(None if end < 0 else end + 1 - self._position)

    def write(self, data):
        size = memoryview(data).nbytes
        if self._position + size > len(self):
            raise ValueError('data out of range')
        self[self._position:self._position + size] = data
        self._position += size
        return size

    def write_byte(self, byte):
        self.write(bytes([byte]))

    def move(self, dest, src, count):
        if min(dest, src, count) < 0 or max(dest, src) + count > len(self):
            raise ValueError('source, destination, or count out of range')
        self[dest:dest + count] = self[src:src + count]

    def resize(self, newsize):
        raise SystemError('mmap: resizing not available--no mremap()')


@atexit.register
def _write_all_back():
    for mapped in list(_written_back):
        mapped._write_back()
