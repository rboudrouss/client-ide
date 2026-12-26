#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/file.h>
#include <sys/select.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <time.h>
#include <unistd.h>
#include "linux.h"

enum {
  LINUX_F_DUPFD = 0,
  LINUX_F_GETFD = 1,
  LINUX_F_SETFD = 2,
  LINUX_F_GETFL = 3,
  LINUX_F_SETFL = 4,
  LINUX_F_GETLK = 5,
  LINUX_F_SETLK = 6,
  LINUX_F_SETLKW = 7,
  LINUX_F_DUPFD_CLOEXEC = 1030,
};
_Static_assert(sizeof(struct flock) == 32, "arm64 layout");

static int wasi_open_flags(uint32_t flags) {
  int converted = flags & LINUX_O_RDWR ? O_RDWR : flags & LINUX_O_WRONLY ? O_WRONLY : O_RDONLY;
  for (int i = 0; i < OPEN_FLAGS; i++)
    if ((flags & open_flags[i].linux) == open_flags[i].linux) converted |= open_flags[i].wasi;
  return converted;
}

int __wrap_fcntl(int fd, int command, ...) {
  va_list arguments;
  va_start(arguments, command);
  intptr_t argument = va_arg(arguments, intptr_t);
  va_end(arguments);
  struct flock *lock = (struct flock *)argument;
  switch (command) {
    case F_DUPFD: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_DUPFD), ul_imm(argument)));
    case F_DUPFD_CLOEXEC: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_DUPFD_CLOEXEC), ul_imm(argument)));
    case F_GETFD: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_GETFD), ul_imm(0)));
    case F_SETFD: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_SETFD), ul_imm(argument)));
    case F_GETFL: {
      int flags = checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_GETFL), ul_imm(0)));
      return flags < 0 ? -1 : wasi_open_flags(flags);
    }
    case F_SETFL: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_SETFL), ul_imm(linux_open_flags(argument))));
    case F_GETLK: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_GETLK), ul_inout(lock, sizeof *lock)));
    case F_SETLK: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_SETLK), ul_in(lock, sizeof *lock)));
    case F_SETLKW: return checked(ul_call(SYS_fcntl, ul_imm(fd), ul_imm(LINUX_F_SETLKW), ul_in(lock, sizeof *lock)));
    default: errno = EINVAL; return -1;
  }
}

int flock(int fd, int operation) {
  return checked(ul_call(SYS_flock, ul_imm(fd), ul_imm(operation)));
}

int __real_chdir(const char *path);

int fchdir(int fd) {
  if (checked(ul_call(SYS_fchdir, ul_imm(fd))) < 0) return -1;
  char link[32], path[4096];
  snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
  ssize_t length = readlink(link, path, sizeof path - 1);
  if (length < 0) return -1;
  path[length] = 0;
  return __real_chdir(path);
}

int fchownat(int directory, const char *path, uid_t owner, gid_t group, int flags) {
  return checked(ul_call(SYS_fchownat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(owner), ul_imm(group),
                         ul_imm(flags & AT_SYMLINK_NOFOLLOW ? LINUX_AT_SYMLINK_NOFOLLOW : 0)));
}

int chown(const char *path, uid_t owner, gid_t group) {
  return fchownat(AT_FDCWD, path, owner, group, 0);
}

int lchown(const char *path, uid_t owner, gid_t group) {
  return fchownat(AT_FDCWD, path, owner, group, AT_SYMLINK_NOFOLLOW);
}

int fchown(int fd, uid_t owner, gid_t group) {
  return checked(ul_call(SYS_fchown, ul_imm(fd), ul_imm(owner), ul_imm(group)));
}

int __wrap_fchmodat(int directory, const char *path, mode_t mode, int flags) {
  if (flags & AT_SYMLINK_NOFOLLOW) {
    errno = ENOTSUP;
    return -1;
  }
  return checked(ul_call(SYS_fchmodat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(mode)));
}

int mknodat(int directory, const char *path, mode_t mode, dev_t device) {
  return checked(ul_call(SYS_mknodat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(mode), ul_imm(device)));
}

int mknod(const char *path, mode_t mode, dev_t device) {
  return mknodat(AT_FDCWD, path, mode, device);
}

int mkfifoat(int directory, const char *path, mode_t mode) {
  return mknodat(directory, path, (mode & 07777) | S_IFIFO, 0);
}

int mkfifo(const char *path, mode_t mode) {
  return mkfifoat(AT_FDCWD, path, mode);
}

struct linux_statfs {
  int64_t type, bsize;
  uint64_t blocks, bfree, bavail, files, ffree;
  int32_t fsid[2];
  int64_t namelen, frsize, flags, spare[4];
};
_Static_assert(sizeof(struct linux_statfs) == 120, "arm64 layout");

static int convert_statfs(int64_t result, const struct linux_statfs *from, struct statvfs *to) {
  if (checked(result) < 0) return -1;
  *to = (struct statvfs){
    .f_bsize = from->bsize, .f_frsize = from->frsize ? from->frsize : from->bsize,
    .f_blocks = from->blocks, .f_bfree = from->bfree, .f_bavail = from->bavail,
    .f_files = from->files, .f_ffree = from->ffree, .f_favail = from->ffree,
    .f_fsid = from->fsid[0], .f_flag = from->flags, .f_namemax = from->namelen, .f_type = from->type,
  };
  return 0;
}

int __wrap_statvfs(const char *restrict path, struct statvfs *restrict stat) {
  struct linux_statfs result;
  return convert_statfs(ul_call(SYS_statfs, ul_str(path), ul_out(&result, sizeof result)), &result, stat);
}

int __wrap_fstatvfs(int fd, struct statvfs *stat) {
  struct linux_statfs result;
  return convert_statfs(ul_call(SYS_fstatfs, ul_imm(fd), ul_out(&result, sizeof result)), &result, stat);
}

static const struct { short wasi, linux; } poll_events[] = {
  { POLLIN, 1 }, { POLLPRI, 2 }, { POLLOUT, 4 }, { POLLERR, 8 }, { POLLHUP, 16 }, { POLLNVAL, 32 },
};
enum { POLL_EVENTS = sizeof poll_events / sizeof *poll_events };

static int poll_for(struct pollfd fds[], nfds_t count, const struct timespec *timeout) {
  struct { int32_t fd; int16_t events, revents; } *converted = calloc(count + 1, sizeof *converted);
  if (!converted) {
    errno = ENOMEM;
    return -1;
  }
  for (nfds_t i = 0; i < count; i++) {
    converted[i].fd = fds[i].fd;
    for (int event = 0; event < POLL_EVENTS; event++)
      if (fds[i].events & poll_events[event].wasi) converted[i].events |= poll_events[event].linux;
  }
  struct linux_time time = { 0 };
  if (timeout) time = (struct linux_time){ timeout->tv_sec, timeout->tv_nsec };
  int ready = checked(ul_call(SYS_ppoll, ul_inout(converted, count * sizeof *converted), ul_imm(count),
                              ul_optional(ul_in, timeout ? &time : NULL, sizeof time), ul_imm(0), ul_imm(0)));
  if (ready >= 0) {
    for (nfds_t i = 0; i < count; i++) {
      fds[i].revents = 0;
      for (int event = 0; event < POLL_EVENTS; event++)
        if (converted[i].revents & poll_events[event].linux) fds[i].revents |= poll_events[event].wasi;
    }
  }
  int error = errno;
  free(converted);
  errno = error;
  return ready;
}

int __wrap_poll(struct pollfd fds[], nfds_t count, int milliseconds) {
  struct timespec timeout = { milliseconds / 1000, milliseconds % 1000 * 1000000 };
  return poll_for(fds, count, milliseconds < 0 ? NULL : &timeout);
}

static int select_for(fd_set *sets[3], const struct timespec *timeout) {
  static const short wanted[] = { POLLIN, POLLOUT, POLLPRI };
  static const short satisfied[] = { POLLIN | POLLHUP | POLLERR, POLLOUT | POLLERR, POLLPRI };
  size_t count = 0;
  for (int set = 0; set < 3; set++)
    if (sets[set]) count += sets[set]->__nfds;
  struct pollfd *fds = calloc(count + 1, sizeof *fds), *next = fds;
  if (!fds) {
    errno = ENOMEM;
    return -1;
  }
  for (int set = 0; set < 3; set++)
    for (size_t i = 0; sets[set] && i < sets[set]->__nfds; i++) *next++ = (struct pollfd){ sets[set]->__fds[i], wanted[set], 0 };
  int ready = poll_for(fds, count, timeout);
  for (size_t i = 0; ready > 0 && i < count; i++)
    if (fds[i].revents & POLLNVAL) {
      errno = EBADF;
      ready = -1;
    }
  if (ready >= 0) {
    ready = 0;
    next = fds;
    for (int set = 0; set < 3; set++) {
      if (!sets[set]) continue;
      size_t size = sets[set]->__nfds;
      sets[set]->__nfds = 0;
      for (size_t i = 0; i < size; i++, next++)
        if (next->revents & satisfied[set]) sets[set]->__fds[sets[set]->__nfds++] = next->fd;
      ready += sets[set]->__nfds;
    }
  }
  int error = errno;
  free(fds);
  errno = error;
  return ready;
}

int __wrap_select(int limit, fd_set *restrict read, fd_set *restrict write, fd_set *restrict exceptional, struct timeval *restrict timeout) {
  struct timespec time;
  if (timeout) time = (struct timespec){ timeout->tv_sec, timeout->tv_usec * 1000 };
  return select_for((fd_set *[]){ read, write, exceptional }, timeout ? &time : NULL);
}

enum { SECOND = 1000000000 };

static struct timespec later(struct timespec from, struct timespec by) {
  long nanoseconds = from.tv_nsec + by.tv_nsec;
  return (struct timespec){ from.tv_sec + by.tv_sec + nanoseconds / SECOND, nanoseconds % SECOND };
}

static struct timespec until(struct timespec from, struct timespec to) {
  int borrow = to.tv_nsec < from.tv_nsec;
  return (struct timespec){ to.tv_sec - from.tv_sec - borrow, to.tv_nsec - from.tv_nsec + borrow * SECOND };
}

int __wrap_clock_nanosleep(clockid_t clock, int flags, const struct timespec *request, struct timespec *remaining) {
  struct timespec now, end = *request;
  if (!(flags & TIMER_ABSTIME)) {
    clock_gettime(clock, &now);
    end = later(now, *request);
  }
  for (;;) {
    clock_gettime(clock, &now);
    struct timespec left = until(now, end);
    if (left.tv_sec < 0) return 0;
    int result = poll_for(NULL, 0, &left);
    if (result < 0) {
      int error = errno;
      clock_gettime(clock, &now);
      left = until(now, end);
      if (remaining && !(flags & TIMER_ABSTIME)) *remaining = left.tv_sec < 0 ? (struct timespec){ 0 } : left;
      return error;
    }
  }
}

int __wrap_nanosleep(const struct timespec *request, struct timespec *remaining) {
  int error = __wrap_clock_nanosleep(CLOCK_MONOTONIC, 0, request, remaining);
  if (error) errno = error;
  return error ? -1 : 0;
}

int __wrap_usleep(unsigned microseconds) {
  return __wrap_nanosleep(&(struct timespec){ microseconds / 1000000, microseconds % 1000000 * 1000 }, NULL);
}

unsigned __wrap_sleep(unsigned seconds) {
  struct timespec left;
  return __wrap_nanosleep(&(struct timespec){ seconds, 0 }, &left) ? left.tv_sec + 1 : 0;
}
