#define _GNU_SOURCE
#include <dirent.h>
#include <emscripten/syscalls.h>
#include <limits.h>
#include <poll.h>
#include <spawn.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <sys/utsname.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>
#include <wasi/api.h>
#include "linux.h"

enum {
  SYS_getcwd = 17,
  SYS_ioctl = 29,
  SYS_getuid = 174,
  SYS_geteuid = 175,
  SYS_getgid = 176,
  SYS_getegid = 177,
  SYS_inotify_init1 = 26,
  SYS_inotify_add_watch = 27,
  SYS_inotify_rm_watch = 28,
  SYS_socket = 198,
  SYS_socketpair = 199,
  SYS_bind = 200,
  SYS_listen = 201,
  SYS_connect = 203,
  SYS_getsockname = 204,
  SYS_getpeername = 205,
  SYS_sendto = 206,
  SYS_recvfrom = 207,
  SYS_setsockopt = 208,
  SYS_getsockopt = 209,
  SYS_shutdown = 210,
  SYS_accept4 = 242,
};

#define WASI_IMPORT(name) \
  __attribute__((import_module("wasi_snapshot_preview1"), import_name(#name))) int32_t wasi_##name

WASI_IMPORT(args_get)(ul_address_t argv, ul_address_t buffer);
WASI_IMPORT(args_sizes_get)(ul_address_t count, ul_address_t size);
WASI_IMPORT(environ_get)(ul_address_t environ, ul_address_t buffer);
WASI_IMPORT(environ_sizes_get)(ul_address_t count, ul_address_t size);
WASI_IMPORT(clock_res_get)(uint32_t clock, ul_address_t resolution);
WASI_IMPORT(clock_time_get)(uint32_t clock, int64_t precision, ul_address_t time);
WASI_IMPORT(random_get)(ul_address_t buffer, uint32_t size);
WASI_IMPORT(fd_read)(int32_t fd, ul_address_t vectors, uint32_t count, ul_address_t size);
WASI_IMPORT(fd_write)(int32_t fd, ul_address_t vectors, uint32_t count, ul_address_t size);
WASI_IMPORT(fd_pread)(int32_t fd, ul_address_t vectors, uint32_t count, int64_t offset, ul_address_t size);
WASI_IMPORT(fd_pwrite)(int32_t fd, ul_address_t vectors, uint32_t count, int64_t offset, ul_address_t size);
WASI_IMPORT(fd_seek)(int32_t fd, int64_t offset, uint32_t whence, ul_address_t position);
WASI_IMPORT(fd_fdstat_get)(int32_t fd, ul_address_t stat);
WASI_IMPORT(fd_filestat_set_size)(int32_t fd, int64_t size);
WASI_IMPORT(fd_readdir)(int32_t fd, ul_address_t buffer, uint32_t size, int64_t cookie, ul_address_t used);
WASI_IMPORT(fd_prestat_get)(int32_t fd, ul_address_t prestat);
WASI_IMPORT(fd_prestat_dir_name)(int32_t fd, ul_address_t path, uint32_t size);
WASI_IMPORT(path_create_directory)(int32_t fd, ul_address_t path, uint32_t size);
WASI_IMPORT(path_remove_directory)(int32_t fd, ul_address_t path, uint32_t size);
WASI_IMPORT(path_unlink_file)(int32_t fd, ul_address_t path, uint32_t size);
WASI_IMPORT(path_rename)(int32_t from, ul_address_t from_path, uint32_t from_size, int32_t to, ul_address_t to_path, uint32_t to_size);
WASI_IMPORT(path_link)(int32_t from, uint32_t flags, ul_address_t from_path, uint32_t from_size, int32_t to, ul_address_t to_path, uint32_t to_size);
WASI_IMPORT(path_symlink)(ul_address_t target, uint32_t target_size, int32_t fd, ul_address_t path, uint32_t size);
WASI_IMPORT(path_readlink)(int32_t fd, ul_address_t path, uint32_t size, ul_address_t buffer, uint32_t buffer_size, ul_address_t used);
WASI_IMPORT(path_filestat_set_times)(int32_t fd, uint32_t flags, ul_address_t path, uint32_t size, int64_t access, int64_t modification, uint32_t times);

struct wasi_vector {
  ul_address_t base;
  uint32_t size;
};

enum { MAX_VECTORS = 16 };

static uint32_t wasi_vectors(struct wasi_vector *to, const __wasi_iovec_t *from, size_t count) {
  if (count > MAX_VECTORS) count = MAX_VECTORS;
  for (size_t i = 0; i < count; i++) to[i] = (struct wasi_vector){ ul_address(from[i].buf), from[i].buf_len };
  return count;
}

__wasi_errno_t __wrap___wasi_fd_read(__wasi_fd_t fd, const __wasi_iovec_t *vectors, size_t count, __wasi_size_t *size) {
  struct wasi_vector converted[MAX_VECTORS];
  uint32_t read = 0;
  int error = wasi_fd_read(fd, ul_address(converted), wasi_vectors(converted, vectors, count), ul_address(&read));
  *size = read;
  return error;
}

__wasi_errno_t __wrap___wasi_fd_write(__wasi_fd_t fd, const __wasi_ciovec_t *vectors, size_t count, __wasi_size_t *size) {
  struct wasi_vector converted[MAX_VECTORS];
  uint32_t written = 0;
  int error = wasi_fd_write(fd, ul_address(converted), wasi_vectors(converted, (const __wasi_iovec_t *)vectors, count), ul_address(&written));
  *size = written;
  return error;
}

__wasi_errno_t __wrap___wasi_fd_pread(__wasi_fd_t fd, const __wasi_iovec_t *vectors, size_t count, __wasi_filesize_t offset, __wasi_size_t *size) {
  struct wasi_vector converted[MAX_VECTORS];
  uint32_t read = 0;
  int error = wasi_fd_pread(fd, ul_address(converted), wasi_vectors(converted, vectors, count), offset, ul_address(&read));
  *size = read;
  return error;
}

__wasi_errno_t __wrap___wasi_fd_pwrite(__wasi_fd_t fd, const __wasi_ciovec_t *vectors, size_t count, __wasi_filesize_t offset, __wasi_size_t *size) {
  struct wasi_vector converted[MAX_VECTORS];
  uint32_t written = 0;
  int error = wasi_fd_pwrite(fd, ul_address(converted), wasi_vectors(converted, (const __wasi_iovec_t *)vectors, count), offset, ul_address(&written));
  *size = written;
  return error;
}

enum { MAX_DIRECTORIES = 1024 };
static int64_t directory_cookies[MAX_DIRECTORIES];

static void rewind_directory(int fd) {
  if (fd >= 0 && fd < MAX_DIRECTORIES) directory_cookies[fd] = 0;
}

__wasi_errno_t __wrap___wasi_fd_seek(__wasi_fd_t fd, __wasi_filedelta_t offset, __wasi_whence_t whence, __wasi_filesize_t *position) {
  if (!offset && whence == __WASI_WHENCE_SET) rewind_directory(fd);
  return wasi_fd_seek(fd, offset, whence, ul_address(position));
}

__wasi_errno_t __wrap___wasi_fd_fdstat_get(__wasi_fd_t fd, __wasi_fdstat_t *stat) {
  return wasi_fd_fdstat_get(fd, ul_address(stat));
}

__wasi_errno_t __wrap___wasi_clock_res_get(__wasi_clockid_t clock, __wasi_timestamp_t *resolution) {
  return wasi_clock_res_get(clock, ul_address(resolution));
}

__wasi_errno_t __wrap___wasi_clock_time_get(__wasi_clockid_t clock, __wasi_timestamp_t precision, __wasi_timestamp_t *time) {
  return wasi_clock_time_get(clock, precision, ul_address(time));
}

__wasi_errno_t __wrap___wasi_random_get(uint8_t *buffer, __wasi_size_t size) {
  return wasi_random_get(ul_address(buffer), size);
}

typedef int32_t (*sizes_getter)(ul_address_t count, ul_address_t size);
typedef int32_t (*strings_getter)(ul_address_t strings, ul_address_t buffer);

static __wasi_errno_t get_sizes(sizes_getter get, __wasi_size_t *count, __wasi_size_t *size) {
  uint32_t sizes[2];
  int error = get(ul_address(&sizes[0]), ul_address(&sizes[1]));
  *count = sizes[0];
  *size = sizes[1];
  return error;
}

static __wasi_errno_t get_strings(sizes_getter get_count, strings_getter get, uint8_t **strings, uint8_t *buffer) {
  __wasi_size_t count, size;
  int error = get_sizes(get_count, &count, &size);
  if (error) return error;
  ul_address_t *addresses = malloc((count + 1) * sizeof *addresses);
  if (!addresses) return ENOMEM;
  error = get(ul_address(addresses), ul_address(buffer));
  for (size_t i = 0; i < count; i++) strings[i] = (uint8_t *)(uintptr_t)addresses[i];
  free(addresses);
  return error;
}

__wasi_errno_t __wrap___wasi_args_sizes_get(__wasi_size_t *count, __wasi_size_t *size) {
  return get_sizes(wasi_args_sizes_get, count, size);
}

__wasi_errno_t __wrap___wasi_args_get(uint8_t **argv, uint8_t *buffer) {
  return get_strings(wasi_args_sizes_get, wasi_args_get, argv, buffer);
}

__wasi_errno_t __wrap___wasi_environ_sizes_get(__wasi_size_t *count, __wasi_size_t *size) {
  return get_sizes(wasi_environ_sizes_get, count, size);
}

__wasi_errno_t __wrap___wasi_environ_get(uint8_t **environ, uint8_t *buffer) {
  return get_strings(wasi_environ_sizes_get, wasi_environ_get, environ, buffer);
}

static int linux_result(int64_t result) {
  return result < 0 ? -error_number(result) : result;
}

static int stat_result(int64_t result, struct linux_stat *from, struct stat *to) {
  return convert_stat(result, from, to) ? linux_result(result) : 0;
}

int __syscall_openat(int directory, const char *path, int flags, ...) {
  mode_t mode = 0;
  if (flags & O_CREAT) {
    va_list arguments;
    va_start(arguments, flags);
    mode = va_arg(arguments, int);
    va_end(arguments);
  }
  uint32_t linux_flags = linux_open_flags(flags) | (flags & O_CLOEXEC ? LINUX_O_CLOEXEC : 0);
  int fd = linux_result(ul_call(SYS_openat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(linux_flags), ul_imm(mode)));
  rewind_directory(fd);
  return fd;
}

int __syscall_chdir(const char *path) {
  return linux_result(ul_call(SYS_chdir, ul_str(path)));
}

int __syscall_getcwd(char *buffer, size_t size) {
  return linux_result(ul_call(SYS_getcwd, ul_out(buffer, size), ul_imm(size)));
}

int __syscall_faccessat(int directory, const char *path, int mode, int flags) {
  return linux_result(ul_call(SYS_faccessat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(mode)));
}

int __syscall_access(const char *path, int mode) {
  return __syscall_faccessat(AT_FDCWD, path, mode, 0);
}

int __syscall_fchmodat2(int directory, const char *path, mode_t mode, int flags) {
  return linux_result(ul_call(SYS_fchmodat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(mode)));
}

int __syscall_chmod(const char *path, mode_t mode) {
  return __syscall_fchmodat2(AT_FDCWD, path, mode, 0);
}

int __syscall_fchmod(int fd, mode_t mode) {
  return linux_result(ul_call(SYS_fchmod, ul_imm(fd), ul_imm(mode)));
}

int __syscall_fchown32(int fd, uid_t owner, gid_t group) {
  return linux_result(ul_call(SYS_fchown, ul_imm(fd), ul_imm(owner), ul_imm(group)));
}

int __syscall_fchownat(int directory, const char *path, uid_t owner, gid_t group, int flags) {
  return linux_result(ul_call(SYS_fchownat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(owner), ul_imm(group), ul_imm(flags)));
}

mode_t __syscall_umask(mode_t mask) {
  return ul_call(SYS_umask, ul_imm(mask));
}

int __syscall_newfstatat(int directory, const char *path, struct stat *stat, int flags) {
  struct linux_stat result;
  int linux_flags = flags & AT_SYMLINK_NOFOLLOW ? LINUX_AT_SYMLINK_NOFOLLOW : 0;
  return stat_result(ul_call(SYS_newfstatat, ul_imm(linux_directory(directory)), ul_str(path),
                             ul_out(&result, sizeof result), ul_imm(linux_flags)), &result, stat);
}

int __syscall_stat64(const char *path, struct stat *stat) {
  return __syscall_newfstatat(AT_FDCWD, path, stat, 0);
}

int __syscall_lstat64(const char *path, struct stat *stat) {
  return __syscall_newfstatat(AT_FDCWD, path, stat, AT_SYMLINK_NOFOLLOW);
}

int __syscall_fstat64(int fd, struct stat *stat) {
  struct linux_stat result;
  return stat_result(ul_call(SYS_fstat, ul_imm(fd), ul_out(&result, sizeof result)), &result, stat);
}

int __syscall_dup(int fd) {
  return linux_result(ul_call(SYS_dup, ul_imm(fd)));
}

int __syscall_dup3(int fd, int target, int flags) {
  return linux_result(ul_call(SYS_dup3, ul_imm(fd), ul_imm(target), ul_imm(flags & O_CLOEXEC ? LINUX_O_CLOEXEC : 0)));
}

int __syscall_pipe2(int fds[2], int flags) {
  return linux_result(ul_call(SYS_pipe2, ul_out(fds, 2 * sizeof *fds), ul_imm(linux_open_flags(flags) | (flags & O_CLOEXEC ? LINUX_O_CLOEXEC : 0))));
}

int __syscall_fcntl64(int fd, int command, ...) {
  va_list arguments;
  va_start(arguments, command);
  int64_t result;
  switch (command) {
    case F_SETLK:
    case F_SETLKW:
      result = ul_call(SYS_fcntl, ul_imm(fd), ul_imm(command), ul_in(va_arg(arguments, void *), sizeof(struct flock)));
      break;
    case F_GETLK:
      result = ul_call(SYS_fcntl, ul_imm(fd), ul_imm(command), ul_inout(va_arg(arguments, void *), sizeof(struct flock)));
      break;
    case F_GETFD:
    case F_GETFL:
      result = ul_call(SYS_fcntl, ul_imm(fd), ul_imm(command), ul_imm(0));
      break;
    default:
      result = ul_call(SYS_fcntl, ul_imm(fd), ul_imm(command), ul_imm(va_arg(arguments, int)));
  }
  va_end(arguments);
  return linux_result(result);
}

int __syscall_ioctl(int fd, int request, ...) {
  va_list arguments;
  va_start(arguments, request);
  void *argument = va_arg(arguments, void *);
  va_end(arguments);
  switch (request) {
    case TIOCGWINSZ:
      return linux_result(ul_call(SYS_ioctl, ul_imm(fd), ul_imm(request), ul_out(argument, sizeof(struct winsize))));
    case FIONREAD:
      return linux_result(ul_call(SYS_ioctl, ul_imm(fd), ul_imm(request), ul_out(argument, sizeof(int))));
    case TCGETS:
      return linux_result(ul_call(SYS_ioctl, ul_imm(fd), ul_imm(request), ul_out(argument, 36)));
    case TCSETS:
    case TCSETSW:
    case TCSETSF:
      return linux_result(ul_call(SYS_ioctl, ul_imm(fd), ul_imm(request), ul_in(argument, 36)));
    default:
      return -ENOTTY;
  }
}

int __syscall_poll(struct pollfd *fds, nfds_t count, int timeout) {
  int64_t duration[2] = { timeout / 1000, timeout % 1000 * 1000000 };
  return linux_result(ul_call(SYS_ppoll, ul_inout(fds, count * sizeof *fds), ul_imm(count),
                              ul_in(timeout < 0 ? NULL : duration, sizeof duration), ul_imm(0), ul_imm(0)));
}

int __syscall_socket(int domain, int type, int protocol, int unused1, int unused2, int unused3) {
  return linux_result(ul_call(SYS_socket, ul_imm(domain), ul_imm(type), ul_imm(protocol)));
}

int __syscall_connect(int fd, const struct sockaddr *address, socklen_t size, int unused1, int unused2, int unused3) {
  return linux_result(ul_call(SYS_connect, ul_imm(fd), ul_in(address, size), ul_imm(size)));
}

int __syscall_socketpair(int domain, int type, int protocol, int fds[2], int unused1, int unused2) {
  return linux_result(ul_call(SYS_socketpair, ul_imm(domain), ul_imm(type), ul_imm(protocol), ul_out(fds, 2 * sizeof *fds)));
}

int __syscall_bind(int fd, const struct sockaddr *address, socklen_t size, int unused1, int unused2, int unused3) {
  return linux_result(ul_call(SYS_bind, ul_imm(fd), ul_in(address, size), ul_imm(size)));
}

int __syscall_listen(int fd, int backlog, int unused1, int unused2, int unused3, int unused4) {
  return linux_result(ul_call(SYS_listen, ul_imm(fd), ul_imm(backlog)));
}

int __syscall_accept4(int fd, struct sockaddr *restrict address, socklen_t *restrict size, int flags, int unused1, int unused2) {
  return linux_result(ul_call(SYS_accept4, ul_imm(fd), ul_optional(ul_out, address, address ? *size : 0),
                              ul_optional(ul_inout, size, sizeof *size), ul_imm(flags)));
}

int __syscall_getsockname(int fd, struct sockaddr *restrict address, socklen_t *restrict size, int unused1, int unused2, int unused3) {
  return linux_result(ul_call(SYS_getsockname, ul_imm(fd), ul_out(address, *size), ul_inout(size, sizeof *size)));
}

int __syscall_getpeername(int fd, struct sockaddr *restrict address, socklen_t *restrict size, int unused1, int unused2, int unused3) {
  return linux_result(ul_call(SYS_getpeername, ul_imm(fd), ul_out(address, *size), ul_inout(size, sizeof *size)));
}

int __syscall_sendto(int fd, const void *data, size_t length, int flags, const struct sockaddr *address, socklen_t size) {
  return linux_result(ul_call(SYS_sendto, ul_imm(fd), ul_in(data, length), ul_imm(length), ul_imm(flags),
                              ul_optional(ul_in, address, size), ul_imm(size)));
}

int __syscall_recvfrom(int fd, void *restrict data, size_t length, int flags, struct sockaddr *restrict address, socklen_t *restrict size) {
  return linux_result(ul_call(SYS_recvfrom, ul_imm(fd), ul_out(data, length), ul_imm(length), ul_imm(flags),
                              ul_optional(ul_out, address, address ? *size : 0), ul_optional(ul_inout, size, sizeof *size)));
}

int __syscall_setsockopt(int fd, int level, int option, const void *value, socklen_t size, int unused) {
  return linux_result(ul_call(SYS_setsockopt, ul_imm(fd), ul_imm(level), ul_imm(option), ul_in(value, size), ul_imm(size)));
}

int __syscall_getsockopt(int fd, int level, int option, void *restrict value, socklen_t *restrict size, int unused) {
  int result = linux_result(ul_call(SYS_getsockopt, ul_imm(fd), ul_imm(level), ul_imm(option), ul_out(value, *size), ul_inout(size, sizeof *size)));
  if (!result && level == SOL_SOCKET && option == SO_ERROR && *(int *)value) *(int *)value = error_number(-*(int *)value);
  return result;
}

int __syscall_shutdown(int fd, int how, int unused1, int unused2, int unused3, int unused4) {
  return linux_result(ul_call(SYS_shutdown, ul_imm(fd), ul_imm(how)));
}

int __syscall_uname(struct utsname *name) {
  return linux_result(ul_call(SYS_uname, ul_out(name, sizeof *name)));
}

static int identity(int number) {
  return linux_result(ul_syscall(number, 0, 0));
}

pid_t __syscall_getpid(void) { return identity(SYS_getpid); }
pid_t __syscall_getppid(void) { return identity(SYS_getppid); }
pid_t __syscall_setsid(void) { return identity(SYS_setsid); }
uid_t __syscall_getuid32(void) { return identity(SYS_getuid); }
uid_t __syscall_geteuid32(void) { return identity(SYS_geteuid); }
gid_t __syscall_getgid32(void) { return identity(SYS_getgid); }
gid_t __syscall_getegid32(void) { return identity(SYS_getegid); }
pid_t __syscall_getpgid(pid_t pid) { return linux_result(ul_call(SYS_getpgid, ul_imm(pid))); }
pid_t __syscall_getsid(pid_t pid) { return linux_result(ul_call(SYS_getsid, ul_imm(pid))); }
int __syscall_setpgid(pid_t pid, pid_t group) { return linux_result(ul_call(SYS_setpgid, ul_imm(pid), ul_imm(group))); }

int kill(pid_t pid, int signal) {
  return checked(ul_call(SYS_kill, ul_imm(pid), ul_imm(signal)));
}

int __syscall_getrusage(int who, struct rusage *usage) {
  struct linux_rusage result;
  int error = linux_result(ul_call(SYS_getrusage, ul_imm(who), ul_out(&result, sizeof result)));
  if (!error) convert_rusage(&result, usage);
  return error;
}

int __syscall_prlimit64(pid_t pid, int resource, const struct rlimit *set, struct rlimit *limit) {
  if (set) return -EPERM;
  return linux_result(ul_call(SYS_prlimit64, ul_imm(pid), ul_imm(resource), ul_imm(0), ul_out(limit, sizeof *limit)));
}

pid_t __syscall_wait4(pid_t pid, int *status, int options, struct rusage *usage) {
  struct linux_rusage result;
  int ignored;
  pid_t child = linux_result(ul_call(SYS_wait4, ul_imm(pid), ul_out(status ? status : &ignored, sizeof *status),
                                     ul_imm(options), ul_out(&result, sizeof result)));
  if (child > 0 && usage) convert_rusage(&result, usage);
  return child;
}

static int root_directory(void) {
  static int root = -1;
  for (int fd = 3; root < 0; fd++) {
    uint32_t prestat[2];
    char name[2];
    if (wasi_fd_prestat_get(fd, ul_address(prestat))) return -1;
    if (prestat[1] == 1 && !wasi_fd_prestat_dir_name(fd, ul_address(name), 1) && name[0] == '/') root = fd;
  }
  return root;
}

struct wasi_path {
  int fd;
  uint32_t size;
  char path[PATH_MAX];
};

static int wasi_path(struct wasi_path *result, int directory, const char *path) {
  size_t size = 0;
  if (!*path) return -ENOENT;
  if (directory != AT_FDCWD && *path != '/') {
    result->fd = directory;
  } else {
    result->fd = root_directory();
    if (*path != '/') {
      int error = __syscall_getcwd(result->path, sizeof result->path);
      if (error < 0) return error;
      size = strlen(result->path);
      result->path[size++] = '/';
    }
  }
  if (size + strlen(path) >= sizeof result->path) return -ENAMETOOLONG;
  strcpy(result->path + size, path);
  if (result->fd == root_directory()) {
    size_t slashes = strspn(result->path, "/");
    memmove(result->path, result->path + slashes, strlen(result->path + slashes) + 1);
    if (!*result->path) strcpy(result->path, ".");
  }
  result->size = strlen(result->path);
  return 0;
}

int __syscall_mkdirat(int directory, const char *path, mode_t mode) {
  struct wasi_path target;
  int error = wasi_path(&target, directory, path);
  if (error) return error;
  error = wasi_path_create_directory(target.fd, ul_address(target.path), target.size);
  if (error) return -error;
  mode_t mask = __syscall_umask(0);
  __syscall_umask(mask);
  return __syscall_fchmodat2(directory, path, mode & ~mask, 0);
}

int __syscall_unlinkat(int directory, const char *path, int flags) {
  struct wasi_path target;
  int error = wasi_path(&target, directory, path);
  if (error) return error;
  return -(flags & AT_REMOVEDIR ? wasi_path_remove_directory : wasi_path_unlink_file)(target.fd, ul_address(target.path), target.size);
}

int __syscall_rmdir(const char *path) {
  return __syscall_unlinkat(AT_FDCWD, path, AT_REMOVEDIR);
}

int __syscall_renameat(int from_directory, const char *from_path, int to_directory, const char *to_path) {
  struct wasi_path from, to;
  int error = wasi_path(&from, from_directory, from_path);
  if (!error) error = wasi_path(&to, to_directory, to_path);
  if (error) return error;
  return -wasi_path_rename(from.fd, ul_address(from.path), from.size, to.fd, ul_address(to.path), to.size);
}

int __syscall_linkat(int from_directory, const char *from_path, int to_directory, const char *to_path, int flags) {
  struct wasi_path from, to;
  int error = wasi_path(&from, from_directory, from_path);
  if (!error) error = wasi_path(&to, to_directory, to_path);
  if (error) return error;
  return -wasi_path_link(from.fd, !!(flags & AT_SYMLINK_FOLLOW), ul_address(from.path), from.size, to.fd, ul_address(to.path), to.size);
}

int __syscall_symlinkat(const char *target, int directory, const char *path) {
  struct wasi_path link;
  int error = wasi_path(&link, directory, path);
  if (error) return error;
  return -wasi_path_symlink(ul_address(target), strlen(target), link.fd, ul_address(link.path), link.size);
}

int __syscall_readlinkat(int directory, const char *path, char *buffer, size_t size) {
  struct wasi_path link;
  uint32_t used;
  int error = wasi_path(&link, directory, path);
  if (error) return error;
  error = wasi_path_readlink(link.fd, ul_address(link.path), link.size, ul_address(buffer), size, ul_address(&used));
  return error ? -error : (int)used;
}

int __syscall_utimensat(int directory, const char *path, const struct timespec times[2], int flags) {
  static const int set[2] = { __WASI_FSTFLAGS_ATIM, __WASI_FSTFLAGS_MTIM };
  static const int now[2] = { __WASI_FSTFLAGS_ATIM_NOW, __WASI_FSTFLAGS_MTIM_NOW };
  struct wasi_path target;
  int64_t values[2] = { 0, 0 };
  uint32_t fields = 0;
  for (int i = 0; i < 2; i++) {
    if (!times || times[i].tv_nsec == UTIME_NOW) {
      fields |= now[i];
    } else if (times[i].tv_nsec != UTIME_OMIT) {
      fields |= set[i];
      values[i] = times[i].tv_sec * 1000000000 + times[i].tv_nsec;
    }
  }
  if (!path) return -ENOSYS;
  int error = wasi_path(&target, directory, path);
  if (error) return error;
  return -wasi_path_filestat_set_times(target.fd, !(flags & AT_SYMLINK_NOFOLLOW), ul_address(target.path), target.size, values[0], values[1], fields);
}

int __syscall_ftruncate64(int fd, off_t size) {
  return -wasi_fd_filestat_set_size(fd, size);
}

int __syscall_truncate64(const char *path, off_t size) {
  int fd = __syscall_openat(AT_FDCWD, path, O_WRONLY | O_CLOEXEC);
  if (fd < 0) return fd;
  int error = __syscall_ftruncate64(fd, size);
  close(fd);
  return error;
}

int __syscall_getdents64(int fd, void *buffer, size_t size) {
  static const unsigned char types[] = {
    [__WASI_FILETYPE_BLOCK_DEVICE] = DT_BLK, [__WASI_FILETYPE_CHARACTER_DEVICE] = DT_CHR, [__WASI_FILETYPE_DIRECTORY] = DT_DIR,
    [__WASI_FILETYPE_REGULAR_FILE] = DT_REG, [__WASI_FILETYPE_SYMBOLIC_LINK] = DT_LNK,
  };
  char entries[sizeof(__wasi_dirent_t) + 2048];
  uint32_t used;
  size_t written = 0;
  if (fd < 0 || fd >= MAX_DIRECTORIES) return -EBADF;
  int error = wasi_fd_readdir(fd, ul_address(entries), sizeof entries, directory_cookies[fd], ul_address(&used));
  if (error) return -error;
  for (uint32_t at = 0; at + sizeof(__wasi_dirent_t) <= used;) {
    __wasi_dirent_t from;
    memcpy(&from, entries + at, sizeof from);
    at += sizeof from;
    if (at + from.d_namlen > used) break;
    size_t record = (offsetof(struct dirent, d_name) + from.d_namlen + 1 + 7) & ~(size_t)7;
    if (written + record > size) break;
    struct dirent *to = (struct dirent *)((char *)buffer + written);
    to->d_ino = from.d_ino;
    to->d_off = from.d_next;
    to->d_reclen = record;
    to->d_type = from.d_type < sizeof types ? types[from.d_type] : DT_UNKNOWN;
    memcpy(to->d_name, entries + at, from.d_namlen);
    to->d_name[from.d_namlen] = 0;
    at += from.d_namlen;
    written += record;
    directory_cookies[fd] = from.d_next;
  }
  return written;
}

struct file_action {
  struct file_action *next, *previous;
  int command, fd, source, flags;
  mode_t mode;
  char path[];
};

enum { ACTION_CLOSE = 1, ACTION_DUP2 = 2, ACTION_OPEN = 3, ACTION_CHDIR = 4, MAX_ACTIONS = 64 };

static ul_address_t *addresses_of(char *const strings[]) {
  size_t count = 0;
  while (strings && strings[count]) count++;
  ul_address_t *addresses = malloc((count + 1) * sizeof *addresses);
  if (!addresses) return NULL;
  for (size_t i = 0; i < count; i++) addresses[i] = ul_address(strings[i]);
  addresses[count] = 0;
  return addresses;
}

static int spawn(pid_t *pid, const char *path, uint32_t flags, const posix_spawn_file_actions_t *file_actions,
                 const posix_spawnattr_t *attributes, char *const argv[], char *const envp[]) {
  struct ul_action actions[MAX_ACTIONS];
  struct ul_spawn request = { .path = ul_address(path), .actions = ul_address(actions), .flags = flags };
  struct file_action *action = file_actions ? file_actions->__actions : NULL;
  while (action && action->next) action = action->next;
  for (; action; action = action->previous) {
    if (action->command == ACTION_CHDIR) {
      request.cwd = ul_address(action->path);
      continue;
    }
    if (request.n_actions == MAX_ACTIONS) return ENOMEM;
    struct ul_action *converted = &actions[request.n_actions++];
    switch (action->command) {
      case ACTION_CLOSE: *converted = (struct ul_action){ .op = UL_CLOSE, .fd = action->fd }; break;
      case ACTION_DUP2: *converted = (struct ul_action){ .op = UL_DUP2, .fd = action->fd, .arg = action->source }; break;
      case ACTION_OPEN:
        *converted = (struct ul_action){ UL_OPEN, action->fd, linux_open_flags(action->flags), action->mode, ul_address(action->path) };
        break;
      default: return ENOSYS;
    }
  }
  if (attributes) {
    if (attributes->__flags & POSIX_SPAWN_SETSID) request.flags |= UL_SPAWN_SETSID;
    if (attributes->__flags & POSIX_SPAWN_SETPGROUP) {
      request.flags |= UL_SPAWN_SETPGROUP;
      request.pgroup = attributes->__pgrp;
    }
    if (attributes->__flags & POSIX_SPAWN_SETSIGMASK) memcpy(&request.sigmask, &attributes->__mask, sizeof request.sigmask);
    if (attributes->__flags & POSIX_SPAWN_SETSIGDEF) memcpy(&request.sigdefault, &attributes->__def, sizeof request.sigdefault);
  }
  ul_address_t *arguments = addresses_of(argv), *environment = addresses_of(envp);
  int child = -1, error = ENOMEM;
  if (arguments && environment) {
    request.argv = ul_address(arguments);
    request.envp = ul_address(environment);
    child = ul_spawn(ul_address(&request));
    error = child < 0 ? error_number(child) : 0;
  }
  free(arguments);
  free(environment);
  if (!error && pid) *pid = child;
  return error;
}

int posix_spawn(pid_t *restrict pid, const char *restrict path, const posix_spawn_file_actions_t *actions,
                const posix_spawnattr_t *restrict attributes, char *const argv[restrict], char *const envp[restrict]) {
  return spawn(pid, path, 0, actions, attributes, argv, envp);
}

int posix_spawnp(pid_t *restrict pid, const char *restrict file, const posix_spawn_file_actions_t *actions,
                 const posix_spawnattr_t *restrict attributes, char *const argv[restrict], char *const envp[restrict]) {
  return spawn(pid, file, UL_SPAWN_PATH, actions, attributes, argv, envp);
}

int system(const char *command) {
  if (!command) return 1;
  pid_t pid;
  int status, error = posix_spawn(&pid, "/bin/sh", NULL, NULL, (char *[]){ "sh", "-c", (char *)command, NULL }, environ);
  if (error) return 127 << 8;
  while (waitpid(pid, &status, 0) < 0)
    if (errno != EINTR) return -1;
  return status;
}

int __syscall_fdatasync(int fd) {
  return fsync(fd) ? -errno : 0;
}

int _msync_js(intptr_t address, size_t length, int protection, int flags, int fd, off_t offset) {
  return -ENOSYS;
}

int flock(int fd, int operation) {
  return checked(ul_call(SYS_flock, ul_imm(fd), ul_imm(operation)));
}

int inotify_init1(int flags) {
  return checked(ul_call(SYS_inotify_init1, ul_imm(linux_open_flags(flags) | (flags & O_CLOEXEC ? LINUX_O_CLOEXEC : 0))));
}

int inotify_init(void) {
  return inotify_init1(0);
}

int inotify_add_watch(int fd, const char *path, uint32_t events) {
  return checked(ul_call(SYS_inotify_add_watch, ul_imm(fd), ul_str(path), ul_imm(events)));
}

int inotify_rm_watch(int fd, int watch) {
  return checked(ul_call(SYS_inotify_rm_watch, ul_imm(fd), ul_imm(watch)));
}

enum { UL_SIG_DFL, UL_SIG_IGN, UL_SIG_CATCH, LAST_SIGNAL = 64 };
UL_IMPORT("sigaction") int32_t ul_sigaction(uint32_t signal, uint32_t how);
UL_IMPORT("sigtake") uint64_t ul_sigtake(uint64_t mask);

int execve(const char *path, char *const argv[], char *const envp[]) {
  static const int passed_to_child[] = { SIGHUP, SIGTERM, SIGUSR1, SIGUSR2, SIGCONT };
  pid_t pid;
  int status, error = spawn(&pid, path, 0, NULL, NULL, argv, envp);
  if (error) {
    errno = error;
    return -1;
  }
  ul_sigaction(SIGINT, UL_SIG_IGN);
  ul_sigaction(SIGQUIT, UL_SIG_IGN);
  for (size_t i = 0; i < sizeof passed_to_child / sizeof *passed_to_child; i++) ul_sigaction(passed_to_child[i], UL_SIG_CATCH);
  while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {
    uint64_t taken = ul_sigtake(~0ull);
    for (int signal = 1; signal <= LAST_SIGNAL; signal++)
      if (taken >> (signal - 1) & 1 && signal != SIGCHLD) kill(pid, signal);
  }
  if (WIFSIGNALED(status)) {
    ul_sigaction(WTERMSIG(status), UL_SIG_DFL);
    kill(getpid(), WTERMSIG(status));
  }
  _Exit(WEXITSTATUS(status));
}
