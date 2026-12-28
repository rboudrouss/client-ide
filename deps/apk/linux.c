#include <sys/types.h>
#include <sys/stat.h>
#include <sys/xattr.h>
#include <unistd.h>
#include "linux.h"

enum {
  SYS_fsetxattr = 7,
  SYS_fgetxattr = 10,
  SYS_flistxattr = 13,
  SYS_fremovexattr = 16,
  SYS_mkdirat = 34,
  SYS_sync = 81,
  SYS_getrandom = 278,
};
enum { LINUX_S_IFIFO = 0010000 };

int fsetxattr(int fd, const char *name, const void *value, size_t size, int flags) {
  return checked(ul_call(SYS_fsetxattr, ul_imm(fd), ul_str(name), ul_in(value, size), ul_imm(size), ul_imm(flags)));
}

ssize_t fgetxattr(int fd, const char *name, void *value, size_t size) {
  return checked(ul_call(SYS_fgetxattr, ul_imm(fd), ul_str(name), ul_out(value, size), ul_imm(size)));
}

ssize_t flistxattr(int fd, char *names, size_t size) {
  return checked(ul_call(SYS_flistxattr, ul_imm(fd), ul_out(names, size), ul_imm(size)));
}

int fremovexattr(int fd, const char *name) {
  return checked(ul_call(SYS_fremovexattr, ul_imm(fd), ul_str(name)));
}

int __wrap_fchownat(int directory, const char *path, uid_t uid, gid_t gid, int flags) {
  int linux_flags = flags & AT_SYMLINK_NOFOLLOW ? LINUX_AT_SYMLINK_NOFOLLOW : 0;
  return checked(ul_call(SYS_fchownat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(uid), ul_imm(gid), ul_imm(linux_flags)));
}

int __wrap_mkdirat(int directory, const char *path, mode_t mode) {
  return checked(ul_call(SYS_mkdirat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(mode)));
}

int __wrap_mknodat(int directory, const char *path, mode_t mode, dev_t device) {
  uint32_t linux_mode = S_ISFIFO(mode) ? LINUX_S_IFIFO | (mode & 07777) : mode;
  return checked(ul_call(SYS_mknodat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(linux_mode), ul_imm((uint32_t)device)));
}

void sync(void) {
  ul_syscall(SYS_sync, 0, 0);
}

ssize_t getrandom(void *buffer, size_t size, unsigned flags) {
  return checked(ul_call(SYS_getrandom, ul_out(buffer, size), ul_imm(size), ul_imm(flags)));
}
