"""What multiprocessing needs to start: memory cannot be shared between WebAssembly programs, so using some is left to Python for Linux."""

import os


def needs_linux():
    from importlib.machinery import PathFinder
    from importlib.util import module_from_spec
    module_from_spec(PathFinder.find_spec(__name__))


def shm_open(*_, **__):
    needs_linux()


def shm_unlink(name):
    os.unlink('/dev/shm/' + name.lstrip('/'))
