#include <errno.h>
#include <linux_functions.h>
#include <net/if.h>
#include <pthread.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <syslog.h>
#include <unistd.h>
#include "../../posix/linux.h"

enum { SYS_tgkill = 131, SYS_gettid = 178 };

#define LETTERS "abcdefghijklmnopqrstuvwxyz0123456789"
#define LETTERS_CHOSEN 6

static pthread_mutex_t database = PTHREAD_MUTEX_INITIALIZER;

static int unavailable(void) {
  errno = ENOSYS;
  return -1;
}

pid_t fork(void) { return unavailable(); }
int initgroups(const char *name, gid_t group) { return unavailable(); }
int setgid(gid_t group) { return unavailable(); }
int setuid(uid_t user) { return unavailable(); }

pid_t gettid(void) { return checked(ul_call(SYS_gettid)); }
int tgkill(pid_t process, pid_t thread, int signal) { return checked(ul_call(SYS_tgkill, ul_imm(process), ul_imm(thread), ul_imm(signal))); }

unsigned if_nametoindex(const char *name) {
  errno = ENODEV;
  return 0;
}

char *if_indextoname(unsigned index, char *name) {
  errno = ENXIO;
  return NULL;
}

void openlog(const char *name, int options, int facility) {}
void closelog(void) {}
int setlogmask(int mask) { return 0xff; }
void syslog(int priority, const char *format, ...) {}

int getdtablesize(void) {
  struct rlimit limit;
  return getrlimit(RLIMIT_NOFILE, &limit) ? 1024 : (int)limit.rlim_cur;
}

char *mktemp(char *template) {
  size_t length = strlen(template);
  if (length < LETTERS_CHOSEN || strcmp(template + length - LETTERS_CHOSEN, "XXXXXX")) {
    errno = EINVAL;
    *template = 0;
    return template;
  }
  for (char *letter = template + length - LETTERS_CHOSEN; *letter; letter++) *letter = LETTERS[arc4random_uniform(sizeof LETTERS - 1)];
  return template;
}

int sendmmsg(int socket, struct mmsghdr *messages, unsigned count, unsigned flags) { return unavailable(); }
int recvmmsg(int socket, struct mmsghdr *messages, unsigned count, unsigned flags, struct timespec *timeout) { return unavailable(); }

static char *keep(const char *text, char **buffer, size_t *size) {
  size_t length = strlen(text) + 1;
  if (length > *size) return NULL;
  char *kept = memcpy(*buffer, text, length);
  *buffer += length;
  *size -= length;
  return kept;
}

static int copy_user(const struct passwd *found, struct passwd *user, char *buffer, size_t size, struct passwd **result) {
  *result = NULL;
  if (!found) return 0;
  *user = *found;
  if (!(user->pw_name = keep(found->pw_name, &buffer, &size)) || !(user->pw_passwd = keep(found->pw_passwd, &buffer, &size)) ||
      !(user->pw_gecos = keep(found->pw_gecos, &buffer, &size)) || !(user->pw_dir = keep(found->pw_dir, &buffer, &size)) ||
      !(user->pw_shell = keep(found->pw_shell, &buffer, &size))) return ERANGE;
  *result = user;
  return 0;
}

static int copy_group(const struct group *found, struct group *group, char *buffer, size_t size, struct group **result) {
  *result = NULL;
  if (!found) return 0;
  *group = *found;
  int count = 0;
  while (found->gr_mem[count]) count++;
  size_t list = (count + 1) * sizeof(char *), padding = -(uintptr_t)buffer % sizeof(char *);
  if (size < padding + list) return ERANGE;
  group->gr_mem = (char **)(buffer + padding);
  buffer += padding + list;
  size -= padding + list;
  group->gr_mem[count] = NULL;
  for (int i = 0; i < count; i++) if (!(group->gr_mem[i] = keep(found->gr_mem[i], &buffer, &size))) return ERANGE;
  if (!(group->gr_name = keep(found->gr_name, &buffer, &size)) || !(group->gr_passwd = keep(found->gr_passwd, &buffer, &size))) return ERANGE;
  *result = group;
  return 0;
}

#define LOCKED(expression) \
  pthread_mutex_lock(&database); \
  int error = expression; \
  pthread_mutex_unlock(&database); \
  return error

int getpwnam_r(const char *name, struct passwd *user, char *buffer, size_t size, struct passwd **result) {
  LOCKED(copy_user(getpwnam(name), user, buffer, size, result));
}

int getpwuid_r(uid_t id, struct passwd *user, char *buffer, size_t size, struct passwd **result) {
  LOCKED(copy_user(getpwuid(id), user, buffer, size, result));
}

int getgrnam_r(const char *name, struct group *group, char *buffer, size_t size, struct group **result) {
  LOCKED(copy_group(getgrnam(name), group, buffer, size, result));
}

int getgrgid_r(gid_t id, struct group *group, char *buffer, size_t size, struct group **result) {
  LOCKED(copy_group(getgrgid(id), group, buffer, size, result));
}

#define MAX_ARGUMENTS 256

#define COLLECT(arguments, first) \
  const char *arguments[MAX_ARGUMENTS] = { first }; \
  va_list rest; \
  va_start(rest, first); \
  for (int i = 1; arguments[i - 1]; i++) { \
    if (i == MAX_ARGUMENTS) { \
      errno = E2BIG; \
      return -1; \
    } \
    arguments[i] = va_arg(rest, const char *); \
  }

int execl(const char *path, const char *first, ...) {
  COLLECT(arguments, first);
  va_end(rest);
  return execv(path, (char *const *)arguments);
}

int execle(const char *path, const char *first, ...) {
  COLLECT(arguments, first);
  char *const *environment = va_arg(rest, char *const *);
  va_end(rest);
  return execve(path, (char *const *)arguments, environment);
}
