"""The memory shared by the processes of multiprocessing."""

from _posixshmem import needs_linux

needs_linux()
