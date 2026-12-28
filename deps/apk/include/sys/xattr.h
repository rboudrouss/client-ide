#pragma once
#include <sys/types.h>

int fsetxattr(int fd, const char *name, const void *value, size_t size, int flags);
ssize_t fgetxattr(int fd, const char *name, void *value, size_t size);
ssize_t flistxattr(int fd, char *names, size_t size);
int fremovexattr(int fd, const char *name);
