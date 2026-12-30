#ifndef CLIENT_IDE_LINUX_FUNCTIONS_H
#define CLIENT_IDE_LINUX_FUNCTIONS_H

#include <grp.h>
#include <pwd.h>
#include <setjmp.h>
#include <stddef.h>
#include <sys/socket.h>

#undef AF_PACKET
#ifndef EAI_ADDRFAMILY
#define EAI_ADDRFAMILY -9
#endif
#undef SO_ATTACH_REUSEPORT_CBPF
#define sigsetjmp(environment, keeps_mask) setjmp(environment)
#define siglongjmp longjmp

#ifndef _GNU_SOURCE
struct ucred {
  pid_t pid;
  uid_t uid;
  gid_t gid;
};
#endif

pid_t fork(void);
int execl(const char *path, const char *first, ...);
int execle(const char *path, const char *first, ...);
int getdtablesize(void);
int getgrgid_r(gid_t id, struct group *group, char *buffer, size_t size, struct group **result);
int getgrnam_r(const char *name, struct group *group, char *buffer, size_t size, struct group **result);
int getpwnam_r(const char *name, struct passwd *user, char *buffer, size_t size, struct passwd **result);
pid_t gettid(void);
int getpwuid_r(uid_t id, struct passwd *user, char *buffer, size_t size, struct passwd **result);
struct mmsghdr;
struct timespec;
int initgroups(const char *name, gid_t group);
char *mktemp(char *template_);
int setgid(gid_t group);
int setuid(uid_t user);
int tgkill(pid_t process, pid_t thread, int signal);

#endif
