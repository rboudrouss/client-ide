#ifndef CLIENT_IDE_LINUX_FUNCTIONS_H
#define CLIENT_IDE_LINUX_FUNCTIONS_H

#include <grp.h>
#include <pwd.h>
#include <setjmp.h>
#include <stddef.h>
#include <sys/socket.h>

#undef AF_PACKET
#undef SO_ATTACH_REUSEPORT_CBPF
#define sigsetjmp(environment, keeps_mask) setjmp(environment)
#define siglongjmp longjmp

pid_t fork(void);
int getdtablesize(void);
int getgrgid_r(gid_t id, struct group *group, char *buffer, size_t size, struct group **result);
int getgrnam_r(const char *name, struct group *group, char *buffer, size_t size, struct group **result);
int getpwnam_r(const char *name, struct passwd *user, char *buffer, size_t size, struct passwd **result);
int getpwuid_r(uid_t id, struct passwd *user, char *buffer, size_t size, struct passwd **result);
struct mmsghdr;
struct timespec;
int initgroups(const char *name, gid_t group);
char *mktemp(char *template_);
int setgid(gid_t group);
int setuid(uid_t user);

#endif
