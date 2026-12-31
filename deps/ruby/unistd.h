#ifndef CLIENT_IDE_RUBY_UNISTD_H
#define CLIENT_IDE_RUBY_UNISTD_H

#include_next <unistd.h>

#ifndef __ASSEMBLER__
#ifdef __cplusplus
extern "C" {
#endif

pid_t fork(void);
pid_t gettid(void);
int execl(const char *path, const char *first, ...);
int execle(const char *path, const char *first, ...);
int getdtablesize(void);
int setgid(gid_t group);
int setuid(uid_t user);

#ifdef __cplusplus
}
#endif
#endif

#endif
