#include <errno.h>
#include <pthread.h>
#include <spawn.h>
#include <stdlib.h>
#include <unistd.h>

#undef _CS_GNU_LIBC_VERSION

#define HAVE_POSIX_SPAWNP 1
#define HAVE_POSIX_SPAWN_FILE_ACTIONS_ADDDUP2 1
#define HAVE_POSIX_SPAWNATTR_SETFLAGS 1

#define fork() (errno = status, -1)
#define pthread_attr_setscope(attributes, scope) 0
#define pthread_exit(status) abort()
