#ifndef CLIENT_IDE_STDLIB_H
#define CLIENT_IDE_STDLIB_H

#include_next <stdlib.h>

#ifdef __cplusplus
extern "C" {
#endif

int posix_openpt(int flags);
int grantpt(int fd);
int unlockpt(int fd);
char *ptsname(int fd);
int ptsname_r(int fd, char *name, size_t size);

#ifdef __cplusplus
}
#endif

#endif
