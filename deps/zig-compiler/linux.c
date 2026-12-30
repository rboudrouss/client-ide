#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <linux_errno.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/ioctl.h>
#include <sys/random.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/uio.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include <wasi/api.h>
#include "linux.h"

#define OWN_PROGRAMS "/opt/wasm/bin/"
#define SELF "/proc/self/exe"

enum {
  RISCV_O_DIRECTORY = 0200000, RISCV_O_NOFOLLOW = 0400000, RISCV_O_TMPFILE = 020000000,
  LINUX_AT_REMOVEDIR = 0x200, LINUX_AT_SYMLINK_FOLLOW = 0x400, LINUX_AT_EMPTY_PATH = 0x1000,
  LINUX_RENAME_NOREPLACE = 1,
};

enum {
  NR_getcwd = 17, NR_dup = 23, NR_dup3, NR_fcntl64, NR_inotify_init1, NR_inotify_add_watch, NR_inotify_rm_watch, NR_ioctl,
  NR_flock = 32, NR_mkdirat = 34, NR_unlinkat, NR_symlinkat, NR_linkat,
  NR_ftruncate64 = 46, NR_faccessat = 48, NR_chdir, NR_fchdir, NR_fchmod = 52, NR_fchmodat, NR_fchownat, NR_fchown, NR_openat, NR_close,
  NR_pipe2 = 59, NR_getdents64 = 61, NR_llseek, NR_read, NR_write, NR_readv, NR_writev, NR_pread64, NR_pwrite64, NR_preadv, NR_pwritev,
  NR_readlinkat = 78, NR_sync = 81, NR_fsync, NR_fdatasync, NR_exit = 93, NR_exit_group, NR_waitid,
  NR_sched_getaffinity = 123, NR_sched_yield, NR_kill = 129, NR_tkill, NR_tgkill, NR_sigaltstack, NR_rt_sigaction = 134, NR_rt_sigprocmask,
  NR_uname = 160, NR_getrusage = 165, NR_umask, NR_prctl, NR_getpid = 172, NR_getppid, NR_getuid, NR_geteuid, NR_getgid, NR_getegid, NR_gettid, NR_sysinfo,
  NR_socket = 198, NR_socketpair, NR_bind, NR_listen, NR_connect = 203, NR_getsockname, NR_getpeername, NR_sendto, NR_recvfrom,
  NR_setsockopt, NR_getsockopt, NR_shutdown, NR_sendmsg, NR_recvmsg, NR_execve = 221, NR_madvise = 233, NR_accept4 = 242,
  NR_prlimit64 = 261, NR_sendmmsg = 269, NR_renameat2 = 276, NR_getrandom = 278, NR_statx = 291,
  NR_clock_gettime64 = 403, NR_clock_getres_time64 = 406, NR_clock_nanosleep_time64, NR_utimensat_time64 = 412, NR_ppoll_time64 = 414,
  NR_futex_time64 = 422, NR_faccessat2 = 439, NR_fchmodat2 = 452,
};

struct linux_statx_time {
  int64_t seconds;
  uint32_t nanoseconds;
  int32_t unused;
};

struct linux_statx {
  uint32_t mask, block_size;
  uint64_t attributes;
  uint32_t links, uid, gid;
  uint16_t mode, unused;
  uint64_t inode, size, blocks, attributes_mask;
  struct linux_statx_time accessed, created, changed, modified;
  uint32_t special_major, special_minor, major, minor;
  uint64_t more[14];
};
_Static_assert(sizeof(struct linux_statx) == 256, "layout");

struct linux_dirent {
  uint64_t inode;
  int64_t offset;
  uint16_t size;
  uint8_t type;
  char name[];
};

struct linux_siginfo {
  int32_t signal, error, code, pid;
  uint32_t uid;
  int32_t status;
  char more[104];
};

static uint32_t result(int64_t value) {
  return value < 0 ? (uint32_t)-linux_errno(errno) : (uint32_t)value;
}

static int directory_of(int fd) {
  return fd == LINUX_AT_FDCWD ? AT_FDCWD : fd;
}

static int from_linux_open(uint32_t flags) {
  static const int modes[] = { O_RDONLY, O_WRONLY, O_RDWR, O_RDWR };
  int own = modes[flags & 3];
  if (flags & LINUX_O_CREAT) own |= O_CREAT;
  if (flags & LINUX_O_EXCL) own |= O_EXCL;
  if (flags & LINUX_O_TRUNC) own |= O_TRUNC;
  if (flags & LINUX_O_APPEND) own |= O_APPEND;
  if (flags & LINUX_O_NONBLOCK) own |= O_NONBLOCK;
  if (flags & RISCV_O_DIRECTORY) own |= O_DIRECTORY;
  if (flags & RISCV_O_NOFOLLOW) own |= O_NOFOLLOW;
  if (flags & LINUX_O_CLOEXEC) own |= O_CLOEXEC;
  return own;
}

struct position {
  int fd;
  __wasi_dircookie_t cookie;
  struct position *next;
};
static struct position *positions;
static pthread_mutex_t positions_lock = PTHREAD_MUTEX_INITIALIZER;

static __wasi_dircookie_t position_of(int fd) {
  __wasi_dircookie_t cookie = 0;
  pthread_mutex_lock(&positions_lock);
  for (struct position *position = positions; position; position = position->next)
    if (position->fd == fd) cookie = position->cookie;
  pthread_mutex_unlock(&positions_lock);
  return cookie;
}

static void set_position(int fd, __wasi_dircookie_t cookie) {
  pthread_mutex_lock(&positions_lock);
  struct position **place = &positions;
  while (*place && (*place)->fd != fd) place = &(*place)->next;
  struct position *position = *place;
  if (!cookie && position) {
    *place = position->next;
    free(position);
  } else if (cookie && (position || (position = calloc(1, sizeof *position)))) {
    if (!*place) *place = position;
    position->fd = fd;
    position->cookie = cookie;
  }
  pthread_mutex_unlock(&positions_lock);
}

static uint8_t linux_type(__wasi_filetype_t type) {
  switch (type) {
    case __WASI_FILETYPE_DIRECTORY: return 4;
    case __WASI_FILETYPE_REGULAR_FILE: return 8;
    case __WASI_FILETYPE_SYMBOLIC_LINK: return 10;
    case __WASI_FILETYPE_CHARACTER_DEVICE: return 2;
    case __WASI_FILETYPE_BLOCK_DEVICE: return 6;
    case __WASI_FILETYPE_SOCKET_DGRAM: case __WASI_FILETYPE_SOCKET_STREAM: return 12;
    default: return 0;
  }
}

static uint32_t read_directory(int fd, char *buffer, size_t size) {
  char entries[8192];
  __wasi_size_t used;
  __wasi_dircookie_t cookie = position_of(fd);
  __wasi_errno_t error = __wasi_fd_readdir(fd, (uint8_t *)entries, sizeof entries, cookie, &used);
  if (error) {
    errno = error;
    return result(-1);
  }
  size_t written = 0;
  for (size_t at = 0; at + sizeof(__wasi_dirent_t) <= used;) {
    __wasi_dirent_t entry;
    memcpy(&entry, entries + at, sizeof entry);
    at += sizeof entry;
    size_t entry_size = (offsetof(struct linux_dirent, name) + entry.d_namlen + 1 + 7) & ~7u;
    if (at + entry.d_namlen > used || written + entry_size > size) break;
    struct linux_dirent *dirent = (struct linux_dirent *)(buffer + written);
    *dirent = (struct linux_dirent){ .inode = entry.d_ino, .offset = entry.d_next, .size = entry_size, .type = linux_type(entry.d_type) };
    memcpy(dirent->name, entries + at, entry.d_namlen);
    memset(dirent->name + entry.d_namlen, 0, entry_size - offsetof(struct linux_dirent, name) - entry.d_namlen);
    at += entry.d_namlen;
    written += entry_size;
    cookie = entry.d_next;
  }
  if (written) set_position(fd, cookie);
  return written;
}

static uint32_t status_of(int fd, const char *path, uint32_t flags, struct linux_statx *status) {
  struct stat stat;
  int failed = !*path && flags & LINUX_AT_EMPTY_PATH ? fstat(fd, &stat) : fstatat(directory_of(fd), path, &stat, flags & LINUX_AT_SYMLINK_NOFOLLOW ? AT_SYMLINK_NOFOLLOW : 0);
  if (failed) return result(-1);
  *status = (struct linux_statx){
    .mask = 0x7ff, .block_size = 4096, .links = stat.st_nlink, .uid = stat.st_uid, .gid = stat.st_gid, .mode = stat.st_mode,
    .inode = stat.st_ino, .size = stat.st_size, .blocks = stat.st_blocks,
    .accessed = { stat.st_atim.tv_sec, stat.st_atim.tv_nsec, 0 },
    .changed = { stat.st_ctim.tv_sec, stat.st_ctim.tv_nsec, 0 },
    .modified = { stat.st_mtim.tv_sec, stat.st_mtim.tv_nsec, 0 },
    .minor = stat.st_dev,
  };
  return 0;
}

static char own_path[PATH_MAX];
static char **initial_environment;

static void find_itself(const char *name) {
  if (strchr(name, '/')) {
    if (!realpath(name, own_path) || strstr(own_path, "/wasm/")) snprintf(own_path, sizeof own_path, "%s", name);
    if (*own_path == '/') return;
    char directory[PATH_MAX];
    if (getcwd(directory, sizeof directory)) snprintf(own_path, sizeof own_path, "%s/%s", directory, name);
    return;
  }
  const char *paths = getenv("PATH");
  for (const char *path = paths ? paths : "/usr/bin"; *path;) {
    size_t size = strcspn(path, ":");
    snprintf(own_path, sizeof own_path, "%.*s/%s", (int)size, path, name);
    if (!access(own_path, X_OK)) return;
    path += size + (path[size] == ':');
  }
  snprintf(own_path, sizeof own_path, "/usr/bin/%s", name);
}

static uint32_t read_link(int fd, const char *path, char *buffer, size_t size) {
  if (strcmp(path, SELF)) return result(readlinkat(directory_of(fd), path, buffer, size));
  size_t length = strlen(own_path);
  if (length > size) length = size;
  memcpy(buffer, own_path, length);
  return length;
}

static uint32_t rename_file(int from_directory, const char *from, int to_directory, const char *to, uint32_t flags) {
  if (flags & ~LINUX_RENAME_NOREPLACE) return -EINVAL;
  if (flags & LINUX_RENAME_NOREPLACE && !faccessat(directory_of(to_directory), to, F_OK, AT_SYMLINK_NOFOLLOW)) {
    errno = EEXIST;
    return result(-1);
  }
  return result(renameat(directory_of(from_directory), from, directory_of(to_directory), to));
}

static uint32_t set_times(int fd, const char *path, const struct linux_time *times, uint32_t flags) {
  enum { LINUX_UTIME_NOW = 0x3fffffff, LINUX_UTIME_OMIT = 0x3ffffffe };
  struct timespec own[2];
  for (int i = 0; times && i < 2; i++) {
    int64_t nanoseconds = times[i].fraction;
    own[i] = (struct timespec){ times[i].seconds, nanoseconds == LINUX_UTIME_NOW ? UTIME_NOW : nanoseconds == LINUX_UTIME_OMIT ? UTIME_OMIT : nanoseconds };
  }
  if (!path || (!*path && flags & LINUX_AT_EMPTY_PATH)) return result(futimens(fd, times ? own : NULL));
  return result(utimensat(directory_of(fd), path, times ? own : NULL, flags & LINUX_AT_SYMLINK_NOFOLLOW ? AT_SYMLINK_NOFOLLOW : 0));
}

static uint32_t wait_for_process(uint32_t type, uint32_t id, struct linux_siginfo *info, uint32_t flags, struct rusage *usage) {
  enum { LINUX_WNOHANG = 1 };
  int status;
  pid_t pid = wait4(type == 1 ? (pid_t)id : -1, &status, flags & LINUX_WNOHANG ? WNOHANG : 0, usage);
  if (pid < 0) return result(-1);
  if (!info) return 0;
  memset(info, 0, sizeof *info);
  if (!pid) return 0;
  info->signal = 17;
  info->pid = pid;
  info->code = WIFEXITED(status) ? 1 : WCOREDUMP(status) ? 3 : 2;
  info->status = WIFEXITED(status) ? WEXITSTATUS(status) : WTERMSIG(status);
  return 0;
}

static uint32_t futex(uint32_t *word, uint32_t operation, uint32_t value, const struct linux_time *timeout) {
  enum { WAIT = 0, WAKE = 1, WAIT_BITSET = 9, WAKE_BITSET = 10, COMMAND = 0x7f, REALTIME = 0x100 };
  int64_t duration = -1;
  switch (operation & COMMAND) {
    case WAIT_BITSET:
    case WAIT:
      if (timeout) {
        duration = timeout->seconds * 1000000000 + timeout->fraction;
        if ((operation & COMMAND) == WAIT_BITSET) {
          struct timespec now;
          clock_gettime(operation & REALTIME ? CLOCK_REALTIME : CLOCK_MONOTONIC, &now);
          duration -= now.tv_sec * 1000000000ll + now.tv_nsec;
        }
        if (duration < 0) duration = 0;
      }
      switch (__builtin_wasm_memory_atomic_wait32((int *)word, value, duration)) {
        case 0: return 0;
        case 1: return -11;
        default: return -110;
      }
    case WAKE_BITSET:
    case WAKE: return __builtin_wasm_memory_atomic_notify((int *)word, value);
    default: return -38;
  }
}

static uint32_t control(int fd, uint32_t request, void *argument) {
  enum { LINUX_TCGETS = 0x5401, LINUX_TCSETS, LINUX_TIOCGWINSZ = 0x5413 };
  switch (request) {
    case LINUX_TCGETS: return ul_call(NR_ioctl, ul_imm(fd), ul_imm(request), ul_out(argument, 36));
    case LINUX_TCSETS: return ul_call(NR_ioctl, ul_imm(fd), ul_imm(request), ul_in(argument, 36));
    case LINUX_TIOCGWINSZ: return ul_call(NR_ioctl, ul_imm(fd), ul_imm(request), ul_out(argument, 8));
    default: return -25;
  }
}

static uint32_t control_file(int fd, uint32_t command, uint32_t argument) {
  enum { LINUX_F_GETFD = 1, LINUX_F_SETFD, LINUX_F_GETFL, LINUX_F_SETFL, LINUX_F_DUPFD = 0, LINUX_F_DUPFD_CLOEXEC = 1030, LINUX_F_SETPIPE_SZ };
  int flags;
  switch (command) {
    case LINUX_F_DUPFD:
    case LINUX_F_DUPFD_CLOEXEC: return result(dup(fd));
    case LINUX_F_GETFD: return result(fcntl(fd, F_GETFD));
    case LINUX_F_SETFD: return result(fcntl(fd, F_SETFD, argument));
    case LINUX_F_GETFL:
      flags = fcntl(fd, F_GETFL);
      if (flags < 0) return result(-1);
      return ((flags & O_ACCMODE) == O_RDWR ? 2 : (flags & O_ACCMODE) == O_WRONLY ? 1 : 0) | (flags & O_APPEND ? LINUX_O_APPEND : 0) | (flags & O_NONBLOCK ? LINUX_O_NONBLOCK : 0);
    case LINUX_F_SETFL: return result(fcntl(fd, F_SETFL, from_linux_open(argument) & (O_APPEND | O_NONBLOCK)));
    case LINUX_F_SETPIPE_SZ: return argument;
    default: return -22;
  }
}

static uint32_t send_messages(int fd, struct { struct msghdr message; uint32_t sent; } *messages, uint32_t count, int flags) {
  for (uint32_t i = 0; i < count; i++) {
    ssize_t sent = sendmsg(fd, &messages[i].message, flags);
    if (sent < 0) return i ? i : result(-1);
    messages[i].sent = sent;
  }
  return count;
}

uint32_t linux_syscall(uint32_t number, uint32_t a, uint32_t b, uint32_t c, uint32_t d, uint32_t e, uint32_t f) {
#define TEXT(value) ((const char *)(uintptr_t)(value))
#define POINTER(value) ((void *)(uintptr_t)(value))
#define WIDE(low, high) ((int64_t)((uint64_t)(high) << 32 | (low)))
  switch (number) {
    case NR_openat: {
      if ((c & RISCV_O_TMPFILE) == RISCV_O_TMPFILE) return -95;
      int fd = openat(directory_of(a), TEXT(b), from_linux_open(c), d);
      if (fd >= 0) set_position(fd, 0);
      return result(fd);
    }
    case NR_close:
      set_position(a, 0);
      return result(close(a));
    case NR_read: return result(read(a, POINTER(b), c));
    case NR_write: return result(write(a, POINTER(b), c));
    case NR_readv: return result(readv(a, POINTER(b), c));
    case NR_writev: return result(writev(a, POINTER(b), c));
    case NR_pread64: return result(pread(a, POINTER(b), c, WIDE(d, e)));
    case NR_pwrite64: return result(pwrite(a, POINTER(b), c, WIDE(d, e)));
    case NR_preadv: return result(preadv(a, POINTER(b), c, WIDE(d, e)));
    case NR_pwritev: return result(pwritev(a, POINTER(b), c, WIDE(d, e)));
    case NR_llseek: {
      static const int origins[] = { SEEK_SET, SEEK_CUR, SEEK_END };
      if (e > 2) return -22;
      if (!b && !c && !e) set_position(a, 0);
      off_t offset = lseek(a, WIDE(c, b), origins[e]);
      if (offset < 0) return result(-1);
      *(uint64_t *)POINTER(d) = offset;
      return 0;
    }
    case NR_statx: return status_of(a, TEXT(b), c, POINTER(e));
    case NR_getdents64: return read_directory(a, POINTER(b), c);
    case NR_mkdirat: return result(mkdirat(directory_of(a), TEXT(b), c));
    case NR_unlinkat: return result(unlinkat(directory_of(a), TEXT(b), c & LINUX_AT_REMOVEDIR ? AT_REMOVEDIR : 0));
    case NR_symlinkat: return result(symlinkat(TEXT(a), directory_of(b), TEXT(c)));
    case NR_linkat: return result(linkat(directory_of(a), TEXT(b), directory_of(c), TEXT(d), e & LINUX_AT_SYMLINK_FOLLOW ? AT_SYMLINK_FOLLOW : 0));
    case NR_readlinkat: return read_link(a, TEXT(b), POINTER(c), d);
    case NR_renameat2: return rename_file(a, TEXT(b), c, TEXT(d), e);
    case NR_ftruncate64: return result(ftruncate(a, WIDE(b, c)));
    case NR_faccessat:
    case NR_faccessat2: return result(faccessat(directory_of(a), TEXT(b), (c & 4 ? R_OK : 0) | (c & 2 ? W_OK : 0) | (c & 1 ? X_OK : 0), 0));
    case NR_fchmod: return result(fchmod(a, b));
    case NR_fchmodat:
    case NR_fchmodat2: return result(fchmodat(directory_of(a), TEXT(b), c, 0));
    case NR_fchown: return result(fchown(a, b, c));
    case NR_fchownat: return result(fchownat(directory_of(a), TEXT(b), c, d, e & LINUX_AT_SYMLINK_NOFOLLOW ? AT_SYMLINK_NOFOLLOW : 0));
    case NR_utimensat_time64: return set_times(a, TEXT(b), POINTER(c), d);
    case NR_flock: return result(flock(a, (b & 1 ? LOCK_SH : 0) | (b & 2 ? LOCK_EX : 0) | (b & 4 ? LOCK_NB : 0) | (b & 8 ? LOCK_UN : 0)));
    case NR_sync:
    case NR_fsync:
    case NR_fdatasync:
    case NR_madvise:
    case NR_prctl: return 0;
    case NR_getcwd: return getcwd(POINTER(a), b) ? strlen(TEXT(a)) + 1 : result(-1);
    case NR_chdir: return result(chdir(TEXT(a)));
    case NR_fchdir: return result(fchdir(a));
    case NR_umask: return umask(a);
    case NR_dup: return result(dup(a));
    case NR_dup3: return result(dup3(a, b, c & LINUX_O_CLOEXEC ? O_CLOEXEC : 0));
    case NR_pipe2: return result(pipe2(POINTER(a), from_linux_open(b) & (O_CLOEXEC | O_NONBLOCK)));
    case NR_fcntl64: return control_file(a, b, c);
    case NR_ioctl: return control(a, b, POINTER(c));
    case NR_inotify_init1: return ul_call(number, ul_imm(a));
    case NR_inotify_add_watch: return ul_call(number, ul_imm(a), ul_str(TEXT(b)), ul_imm(c));
    case NR_inotify_rm_watch: return ul_call(number, ul_imm(a), ul_imm(b));
    case NR_ppoll_time64: return ul_call(SYS_ppoll, ul_inout(POINTER(a), b * 8), ul_imm(b), ul_optional(ul_in, POINTER(c), sizeof(struct linux_time)), ul_null(0), ul_imm(8));
    case NR_exit:
    case NR_exit_group: _Exit(a);
    case NR_waitid: return wait_for_process(a, b, POINTER(c), d, POINTER(e));
    case NR_execve: return result(execve(TEXT(a), POINTER(b), POINTER(c)));
    case NR_kill: return result(kill(a, b));
    case NR_tkill:
    case NR_tgkill:
    case NR_sigaltstack: return 0;
    case NR_rt_sigaction:
      if (c) memset(POINTER(c), 0, 16);
      return 0;
    case NR_rt_sigprocmask:
      if (c) memset(POINTER(c), 0, 8);
      return 0;
    case NR_sched_getaffinity: return ul_call(SYS_sched_getaffinity, ul_imm(0), ul_imm(b), ul_out(POINTER(c), b));
    case NR_sched_yield: return sched_yield();
    case NR_getpid: return getpid();
    case NR_getppid: return getppid();
    case NR_getuid: return getuid();
    case NR_geteuid: return geteuid();
    case NR_getgid: return getgid();
    case NR_getegid: return getegid();
    case NR_gettid: return (uint32_t)(uintptr_t)pthread_self();
    case NR_uname: return ul_call(number, ul_out(POINTER(a), 390));
    case NR_getrusage: return result(getrusage(a ? RUSAGE_CHILDREN : RUSAGE_SELF, POINTER(b)));
    case NR_prlimit64: return ul_call(number, ul_imm(a), ul_imm(b), ul_optional(ul_in, POINTER(c), 16), ul_optional(ul_out, POINTER(d), 16));
    case NR_getrandom: return getentropy(POINTER(a), b) ? result(-1) : b;
    case NR_clock_gettime64: {
      struct timespec now;
      if (clock_gettime(a ? CLOCK_MONOTONIC : CLOCK_REALTIME, &now)) return result(-1);
      *(struct linux_time *)POINTER(b) = (struct linux_time){ now.tv_sec, now.tv_nsec };
      return 0;
    }
    case NR_clock_getres_time64:
      if (b) *(struct linux_time *)POINTER(b) = (struct linux_time){ 0, 1000 };
      return 0;
    case NR_clock_nanosleep_time64: {
      const struct linux_time *time = POINTER(c);
      struct timespec request = { time->seconds, time->fraction };
      return -linux_errno(clock_nanosleep(a ? CLOCK_MONOTONIC : CLOCK_REALTIME, b ? TIMER_ABSTIME : 0, &request, NULL));
    }
    case NR_futex_time64: return futex(POINTER(a), b, c, POINTER(d));
    case NR_socket: return result(socket(a, b, c));
    case NR_socketpair: return result(socketpair(a, b, c, POINTER(d)));
    case NR_bind: return result(bind(a, POINTER(b), c));
    case NR_listen: return result(listen(a, b));
    case NR_connect: return result(connect(a, POINTER(b), c));
    case NR_accept4: return result(accept4(a, POINTER(b), POINTER(c), d));
    case NR_getsockname: return result(getsockname(a, POINTER(b), POINTER(c)));
    case NR_getpeername: return result(getpeername(a, POINTER(b), POINTER(c)));
    case NR_sendto: return result(sendto(a, POINTER(b), c, d, POINTER(e), f));
    case NR_recvfrom: return result(recvfrom(a, POINTER(b), c, d, POINTER(e), POINTER(f)));
    case NR_setsockopt: return result(setsockopt(a, b, c, POINTER(d), e));
    case NR_getsockopt: return result(getsockopt(a, b, c, POINTER(d), POINTER(e)));
    case NR_shutdown: return result(shutdown(a, b));
    case NR_sendmsg: return result(sendmsg(a, POINTER(b), c));
    case NR_recvmsg: return result(recvmsg(a, POINTER(b), c));
    case NR_sendmmsg: return send_messages(a, POINTER(b), c, d);
    default: return -38;
  }
}

void *linux_allocate(size_t alignment, size_t size) {
  if (alignment <= 16) return malloc(size);
  void *memory;
  return posix_memalign(&memory, alignment, size) ? NULL : memory;
}

void *linux_reallocate(void *memory, size_t size) {
  return realloc(memory, size);
}

void linux_free(void *memory) {
  free(memory);
}

struct start {
  void (*entry)(void *);
  void *argument;
};

static void *run_thread(void *pointer) {
  struct start start = *(struct start *)pointer;
  free(pointer);
  start.entry(start.argument);
  return NULL;
}

pthread_t linux_thread_spawn(size_t stack_size, void (*entry)(void *), void *argument) {
  pthread_attr_t attributes;
  pthread_t thread = NULL;
  struct start *start = malloc(sizeof *start);
  if (!start) return NULL;
  *start = (struct start){ entry, argument };
  pthread_attr_init(&attributes);
  pthread_attr_setstacksize(&attributes, stack_size);
  if (pthread_create(&thread, &attributes, run_thread, start)) {
    free(start);
    thread = NULL;
  }
  pthread_attr_destroy(&attributes);
  return thread;
}

void linux_thread_join(pthread_t thread) {
  pthread_join(thread, NULL);
}

void linux_thread_detach(pthread_t thread) {
  pthread_detach(thread);
}

static const char *own_program(char **argv) {
  static const char *names[] = { "clang", "ld.lld", "wasm-ld", "lld-link" };
  if (strcmp(argv[0], own_path) || !argv[1]) return NULL;
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) {
    if (!strcmp(argv[1], names[i])) return names[i];
  }
  return NULL;
}

int32_t linux_spawn(const char *program, char **argv, char **envp, const char *path, int directory, const int *fds, uint32_t count, int32_t group) {
  posix_spawn_file_actions_t actions;
  posix_spawnattr_t attributes;
  char directory_path[32];
  pid_t pid;
  char native[PATH_MAX];
  const char *name = own_program(argv);
  if (name) {
    snprintf(native, sizeof native, OWN_PROGRAMS "%s", name);
    program = native;
    argv++;
  }
  posix_spawn_file_actions_init(&actions);
  posix_spawnattr_init(&attributes);
  for (uint32_t i = 0; i < count; i++) {
    if (fds[i] == -2) posix_spawn_file_actions_addclose(&actions, i);
    else if (fds[i] >= 0) posix_spawn_file_actions_adddup2(&actions, fds[i], i);
  }
  if (directory >= 0) {
    snprintf(directory_path, sizeof directory_path, "/proc/self/fd/%d", directory);
    path = directory_path;
  }
  if (path) posix_spawn_file_actions_addchdir_np(&actions, path);
  if (group >= 0) {
    posix_spawnattr_setflags(&attributes, POSIX_SPAWN_SETPGROUP);
    posix_spawnattr_setpgroup(&attributes, group);
  }
  int error = posix_spawnp(&pid, program, &actions, &attributes, argv, envp);
  posix_spawn_file_actions_destroy(&actions);
  posix_spawnattr_destroy(&attributes);
  return error ? -linux_errno(error) : pid;
}

int linux_run_program(const char *name, char **argv) {
  char program[PATH_MAX];
  int status;
  pid_t pid;
  snprintf(program, sizeof program, OWN_PROGRAMS "%s", name);
  argv[0] = program;
  int error = posix_spawn(&pid, program, NULL, NULL, argv, initial_environment);
  if (error) {
    fprintf(stderr, "%s: %s\n", program, strerror(error));
    return 1;
  }
  if (waitpid(pid, &status, 0) < 0) return 1;
  return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}

int linux_main(int argc, char **argv, char **envp);

extern char **environ;

int main(int argc, char **argv) {
  initial_environment = environ;
  find_itself(argv[0]);
  return linux_main(argc, argv, environ);
}
