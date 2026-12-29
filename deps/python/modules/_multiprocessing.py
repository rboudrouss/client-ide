"""Semaphores between processes, made of a named pipe: it holds a byte for each unit left, or for each one taken when too many are left."""

import array
import fcntl
import os
import select
import termios
import threading
import time

RECURSIVE_MUTEX, SEMAPHORE = 0, 1
CAPACITY, LARGER_CAPACITY = 1 << 16, 1 << 20
F_SETPIPE_SZ = 1031

flags = {'HAVE_SEM_OPEN': 1, 'HAVE_SEM_TIMEDWAIT': 1}


def _path(name):
    return '/dev/shm/sem.' + name.lstrip('/')


def sem_unlink(name):
    os.unlink(_path(name))


class SemLock:
    SEM_VALUE_MAX = 2147483647

    def __init__(self, kind, value, maxvalue, name, unlink):
        if kind not in (RECURSIVE_MUTEX, SEMAPHORE):
            raise ValueError('unrecognized kind')
        if value > CAPACITY // 2:
            name = f'{name}+{value}'
        os.mkfifo(_path(name), 0o600)
        self._open(kind, maxvalue, name)
        if self._untaken:
            self._enlarge()
        else:
            os.write(self.handle, bytes(value))
        if unlink:
            sem_unlink(name)
            self.name = None

    @classmethod
    def _rebuild(cls, handle, kind, maxvalue, name):
        self = cls.__new__(cls)
        self._open(kind, maxvalue, name)
        return self

    def _open(self, kind, maxvalue, name):
        self.kind, self.maxvalue, self.name = kind, maxvalue, name
        self._untaken = int(name.partition('+')[2] or 0)
        self._owner, self._held = None, 0
        self.handle = os.open(_path(name), os.O_RDWR | os.O_NONBLOCK | os.O_CLOEXEC)

    def _enlarge(self):
        try:
            fcntl.fcntl(self.handle, F_SETPIPE_SZ, LARGER_CAPACITY)
        except OSError:
            pass

    def __del__(self, close=os.close):
        if hasattr(self, 'handle'):
            close(self.handle)

    def _add(self):
        try:
            os.write(self.handle, b'\0')
        except BlockingIOError:
            pass

    def _remove(self):
        try:
            return bool(os.read(self.handle, 1))
        except BlockingIOError:
            return False

    def _wait(self, deadline):
        ready = select.poll()
        ready.register(self.handle, select.POLLIN)
        while not self._remove():
            left = None if deadline is None else deadline - time.monotonic()
            if left is not None and left <= 0:
                return False
            ready.poll(None if left is None else left * 1000)
        return True

    def acquire(self, block=True, timeout=None):
        if self.kind == RECURSIVE_MUTEX and self._is_mine():
            self._held += 1
            return True
        if self._untaken:
            self._add()
        elif not self._remove():
            if not block or not self._wait(None if timeout is None else time.monotonic() + timeout):
                return False
        self._owner = threading.get_ident()
        self._held += 1
        return True

    def release(self):
        if self.kind == RECURSIVE_MUTEX:
            if not self._is_mine():
                raise AssertionError('attempt to release recursive lock not owned by thread')
            if self._held > 1:
                self._held -= 1
                return
        elif self._get_value() >= self.maxvalue:
            raise ValueError('semaphore or lock released too many times')
        self._held -= 1
        if self._untaken:
            self._remove()
        else:
            self._add()

    def __enter__(self):
        return self.acquire()

    def __exit__(self, *_):
        self.release()

    def _count(self):
        return self._held

    def _is_mine(self):
        return self._held > 0 and self._owner == threading.get_ident()

    def _get_value(self):
        size = array.array('i', [0])
        fcntl.ioctl(self.handle, termios.FIONREAD, size)
        return self._untaken - size[0] if self._untaken else size[0]

    def _is_zero(self):
        return self._get_value() == 0

    def _after_fork(self):
        self._held = 0
