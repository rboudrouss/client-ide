#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#include "unkernel-linux.h"

enum {
  SYS_dup = 23,
  SYS_dup3 = 24,
  SYS_faccessat = 48,
  SYS_chdir = 49,
  SYS_fchmod = 52,
  SYS_fchmodat = 53,
  SYS_openat = 56,
  SYS_pipe2 = 59,
  SYS_newfstatat = 79,
  SYS_fstat = 80,
  SYS_kill = 129,
  SYS_getrusage = 165,
  SYS_umask = 166,
  SYS_getpid = 172,
  SYS_getppid = 173,
  SYS_wait4 = 260,
};

enum {
  LINUX_AT_FDCWD = -100,
  LINUX_AT_SYMLINK_NOFOLLOW = 0x100,
  LINUX_O_WRONLY = 01,
  LINUX_O_RDWR = 02,
  LINUX_O_CREAT = 0100,
  LINUX_O_EXCL = 0200,
  LINUX_O_TRUNC = 01000,
  LINUX_O_APPEND = 02000,
  LINUX_O_NONBLOCK = 04000,
  LINUX_O_DSYNC = 010000,
  LINUX_O_DIRECTORY = 040000,
  LINUX_O_NOFOLLOW = 0100000,
  LINUX_O_CLOEXEC = 02000000,
  LINUX_O_SYNC = 04010000,
};

static const unsigned char wasi_errno[] = {
  [1] = EPERM, [2] = ENOENT, [3] = ESRCH, [4] = EINTR, [5] = EIO, [6] = ENXIO, [7] = E2BIG, [8] = ENOEXEC,
  [9] = EBADF, [10] = ECHILD, [11] = EAGAIN, [12] = ENOMEM, [13] = EACCES, [14] = EFAULT, [16] = EBUSY,
  [17] = EEXIST, [18] = EXDEV, [19] = ENODEV, [20] = ENOTDIR, [21] = EISDIR, [22] = EINVAL, [23] = ENFILE,
  [24] = EMFILE, [25] = ENOTTY, [26] = ETXTBSY, [27] = EFBIG, [28] = ENOSPC, [29] = ESPIPE, [30] = EROFS,
  [31] = EMLINK, [32] = EPIPE, [33] = EDOM, [34] = ERANGE, [35] = EDEADLK, [36] = ENAMETOOLONG, [37] = ENOLCK,
  [38] = ENOSYS, [39] = ENOTEMPTY, [40] = ELOOP, [42] = ENOMSG, [43] = EIDRM, [67] = ENOLINK, [71] = EPROTO,
  [72] = EMULTIHOP, [74] = EBADMSG, [75] = EOVERFLOW, [84] = EILSEQ, [88] = ENOTSOCK, [89] = EDESTADDRREQ,
  [90] = EMSGSIZE, [91] = EPROTOTYPE, [92] = ENOPROTOOPT, [93] = EPROTONOSUPPORT, [95] = ENOTSUP,
  [97] = EAFNOSUPPORT, [98] = EADDRINUSE, [99] = EADDRNOTAVAIL, [100] = ENETDOWN, [101] = ENETUNREACH,
  [102] = ENETRESET, [103] = ECONNABORTED, [104] = ECONNRESET, [105] = ENOBUFS, [106] = EISCONN,
  [107] = ENOTCONN, [110] = ETIMEDOUT, [111] = ECONNREFUSED, [113] = EHOSTUNREACH, [114] = EALREADY,
  [115] = EINPROGRESS, [116] = ESTALE, [122] = EDQUOT, [125] = ECANCELED, [130] = EOWNERDEAD, [131] = ENOTRECOVERABLE,
};

static int error_number(int64_t result) {
  uint64_t linux_errno = -result;
  int converted = linux_errno < sizeof wasi_errno ? wasi_errno[linux_errno] : 0;
  return converted ? converted : EINVAL;
}

static int64_t checked(int64_t result) {
  if (result >= 0) return result;
  errno = error_number(result);
  return -1;
}

static int64_t linux_directory(int fd) {
  return fd == AT_FDCWD ? LINUX_AT_FDCWD : fd;
}

static uint32_t linux_open_flags(int flags) {
  static const struct { int wasi, linux; } conversions[] = {
    { O_CREAT, LINUX_O_CREAT }, { O_EXCL, LINUX_O_EXCL }, { O_TRUNC, LINUX_O_TRUNC }, { O_APPEND, LINUX_O_APPEND },
    { O_NONBLOCK, LINUX_O_NONBLOCK }, { O_DSYNC, LINUX_O_DSYNC }, { O_SYNC, LINUX_O_SYNC },
    { O_DIRECTORY, LINUX_O_DIRECTORY }, { O_NOFOLLOW, LINUX_O_NOFOLLOW },
  };
  uint32_t converted = 0;
  if ((flags & O_RDWR) == O_RDWR) converted = LINUX_O_RDWR;
  else if (flags & O_WRONLY) converted = LINUX_O_WRONLY;
  for (size_t i = 0; i < sizeof conversions / sizeof *conversions; i++)
    if (flags & conversions[i].wasi) converted |= conversions[i].linux;
  return converted;
}

int __real_chdir(const char *path);

int __wrap_chdir(const char *path) {
  if (checked(ul_call(SYS_chdir, ul_str(path))) < 0) return -1;
  return __real_chdir(path);
}

__attribute__((constructor(101))) static void start_in_working_directory(void) {
  int size = ul_start_cwd(NULL, 0);
  if (size <= 1) return;
  char *path = malloc(size);
  if (path && ul_start_cwd(path, size) == size) __real_chdir(path);
  free(path);
}

int __wrap_openat(int directory, const char *path, int flags, ...) {
  mode_t mode = 0;
  if (flags & O_CREAT) {
    va_list arguments;
    va_start(arguments, flags);
    mode = va_arg(arguments, int);
    va_end(arguments);
  }
  return checked(ul_call(SYS_openat, ul_imm(linux_directory(directory)), ul_str(path),
                         ul_imm(linux_open_flags(flags) | LINUX_O_CLOEXEC), ul_imm(mode)));
}

int __wrap_open(const char *path, int flags, ...) {
  mode_t mode = 0;
  if (flags & O_CREAT) {
    va_list arguments;
    va_start(arguments, flags);
    mode = va_arg(arguments, int);
    va_end(arguments);
  }
  return __wrap_openat(AT_FDCWD, path, flags, mode);
}

int __wrap_faccessat(int directory, const char *path, int mode, int flags) {
  int linux_mode = (mode & R_OK ? 4 : 0) | (mode & W_OK ? 2 : 0) | (mode & X_OK ? 1 : 0);
  return checked(ul_call(SYS_faccessat, ul_imm(linux_directory(directory)), ul_str(path), ul_imm(linux_mode)));
}

int __wrap_access(const char *path, int mode) {
  return __wrap_faccessat(AT_FDCWD, path, mode, 0);
}

int __wrap_chmod(const char *path, mode_t mode) {
  return checked(ul_call(SYS_fchmodat, ul_imm(LINUX_AT_FDCWD), ul_str(path), ul_imm(mode)));
}

int __wrap_fchmod(int fd, mode_t mode) {
  return checked(ul_call(SYS_fchmod, ul_imm(fd), ul_imm(mode)));
}

mode_t umask(mode_t mask) {
  return ul_call(SYS_umask, ul_imm(mask));
}

struct linux_time {
  int64_t seconds, fraction;
};

struct linux_stat {
  uint64_t dev, ino;
  uint32_t mode, nlink, uid, gid;
  uint64_t rdev, pad1;
  int64_t size;
  int32_t blksize, pad2;
  int64_t blocks;
  struct linux_time atime, mtime, ctime;
  uint32_t unused[2];
};
_Static_assert(sizeof(struct linux_stat) == 128, "arm64 layout");

static struct timespec timespec_of(struct linux_time time) {
  return (struct timespec){ .tv_sec = time.seconds, .tv_nsec = time.fraction };
}

static int convert_stat(int64_t result, const struct linux_stat *from, struct stat *to) {
  if (checked(result) < 0) return -1;
  *to = (struct stat){
    .st_dev = from->dev, .st_ino = from->ino, .st_nlink = from->nlink, .st_mode = from->mode,
    .st_uid = from->uid, .st_gid = from->gid, .st_rdev = from->rdev, .st_size = from->size,
    .st_blksize = from->blksize, .st_blocks = from->blocks, .st_atim = timespec_of(from->atime),
    .st_mtim = timespec_of(from->mtime), .st_ctim = timespec_of(from->ctime),
  };
  return 0;
}

int __wrap_fstatat(int directory, const char *restrict path, struct stat *restrict stat, int flags) {
  struct linux_stat result;
  int linux_flags = flags & AT_SYMLINK_NOFOLLOW ? LINUX_AT_SYMLINK_NOFOLLOW : 0;
  return convert_stat(ul_call(SYS_newfstatat, ul_imm(linux_directory(directory)), ul_str(path),
                              ul_out(&result, sizeof result), ul_imm(linux_flags)), &result, stat);
}

int __wrap_stat(const char *restrict path, struct stat *restrict stat) {
  return __wrap_fstatat(AT_FDCWD, path, stat, 0);
}

int __wrap_lstat(const char *restrict path, struct stat *restrict stat) {
  return __wrap_fstatat(AT_FDCWD, path, stat, AT_SYMLINK_NOFOLLOW);
}

int __wrap_fstat(int fd, struct stat *stat) {
  struct linux_stat result;
  return convert_stat(ul_call(SYS_fstat, ul_imm(fd), ul_out(&result, sizeof result)), &result, stat);
}

int __wrap_dup(int fd) {
  return checked(ul_call(SYS_dup, ul_imm(fd)));
}

int __wrap_dup2(int fd, int target) {
  if (fd == target) return fcntl(fd, F_GETFL) < 0 ? -1 : fd;
  return checked(ul_call(SYS_dup3, ul_imm(fd), ul_imm(target), ul_imm(0)));
}

int __wrap_pipe(int fds[2]) {
  return checked(ul_call(SYS_pipe2, ul_out(fds, 2 * sizeof *fds), ul_imm(LINUX_O_CLOEXEC)));
}

pid_t getpid(void) {
  return ul_syscall(SYS_getpid, 0, NULL);
}

pid_t getppid(void) {
  return ul_syscall(SYS_getppid, 0, NULL);
}

int kill(pid_t pid, int signal) {
  return checked(ul_call(SYS_kill, ul_imm(pid), ul_imm(signal)));
}

struct linux_rusage {
  struct linux_time utime, stime;
  int64_t maxrss, ixrss, idrss, isrss, minflt, majflt, nswap, inblock, oublock, msgsnd, msgrcv, nsignals, nvcsw, nivcsw;
};
_Static_assert(sizeof(struct linux_rusage) == 144, "arm64 layout");

static void convert_rusage(const struct linux_rusage *from, struct rusage *to) {
  *to = (struct rusage){
    .ru_utime = { from->utime.seconds, from->utime.fraction }, .ru_stime = { from->stime.seconds, from->stime.fraction },
    .ru_maxrss = from->maxrss, .ru_minflt = from->minflt, .ru_majflt = from->majflt, .ru_inblock = from->inblock,
    .ru_oublock = from->oublock, .ru_nvcsw = from->nvcsw, .ru_nivcsw = from->nivcsw,
  };
}

int getrusage(int who, struct rusage *usage) {
  struct linux_rusage result;
  if (checked(ul_call(SYS_getrusage, ul_imm(who), ul_out(&result, sizeof result))) < 0) return -1;
  convert_rusage(&result, usage);
  return 0;
}

pid_t wait4(pid_t pid, int *status, int options, struct rusage *usage) {
  struct linux_rusage result;
  int ignored;
  pid_t child = checked(ul_call(SYS_wait4, ul_imm(pid), ul_out(status ? status : &ignored, sizeof *status),
                                ul_imm(options), ul_out(&result, sizeof result)));
  if (child > 0 && usage) convert_rusage(&result, usage);
  return child;
}

pid_t waitpid(pid_t pid, int *status, int options) {
  return wait4(pid, status, options, NULL);
}

pid_t wait(int *status) {
  return wait4(-1, status, 0, NULL);
}

int posix_spawn_file_actions_init(posix_spawn_file_actions_t *actions) {
  *actions = (posix_spawn_file_actions_t){ 0 };
  return 0;
}

int posix_spawn_file_actions_destroy(posix_spawn_file_actions_t *actions) {
  for (int i = 0; i < actions->count; i++) free((char *)actions->actions[i].path);
  free(actions->actions);
  free(actions->cwd);
  return posix_spawn_file_actions_init(actions);
}

static int add_action(posix_spawn_file_actions_t *actions, struct ul_action action) {
  struct ul_action *grown = realloc(actions->actions, (actions->count + 1) * sizeof *grown);
  if (!grown) return ENOMEM;
  actions->actions = grown;
  grown[actions->count++] = action;
  return 0;
}

int posix_spawn_file_actions_addopen(posix_spawn_file_actions_t *actions, int fd, const char *path, int flags, mode_t mode) {
  char *copy = strdup(path);
  if (!copy) return ENOMEM;
  int error = add_action(actions, (struct ul_action){ UL_OPEN, fd, linux_open_flags(flags), mode, copy });
  if (error) free(copy);
  return error;
}

int posix_spawn_file_actions_addclose(posix_spawn_file_actions_t *actions, int fd) {
  return add_action(actions, (struct ul_action){ .op = UL_CLOSE, .fd = fd });
}

int posix_spawn_file_actions_adddup2(posix_spawn_file_actions_t *actions, int fd, int target) {
  return add_action(actions, (struct ul_action){ .op = UL_DUP2, .fd = target, .arg = fd });
}

int posix_spawn_file_actions_addchdir_np(posix_spawn_file_actions_t *actions, const char *path) {
  char *copy = strdup(path);
  if (!copy) return ENOMEM;
  free(actions->cwd);
  actions->cwd = copy;
  return 0;
}

int posix_spawnattr_init(posix_spawnattr_t *attributes) {
  *attributes = (posix_spawnattr_t){ 0 };
  return 0;
}

int posix_spawnattr_destroy(posix_spawnattr_t *attributes) {
  return 0;
}

int posix_spawnattr_setflags(posix_spawnattr_t *attributes, short flags) {
  attributes->flags = flags;
  return 0;
}

int posix_spawnattr_setpgroup(posix_spawnattr_t *attributes, pid_t pgroup) {
  attributes->pgroup = pgroup;
  return 0;
}

static int spawn(pid_t *pid, const char *path, uint32_t flags, const posix_spawn_file_actions_t *actions,
                 const posix_spawnattr_t *attributes, char *const argv[], char *const envp[]) {
  static char *const empty[] = { NULL };
  struct ul_spawn request = { .path = path, .argv = (const char *const *)argv, .envp = (const char *const *)(envp ? envp : empty), .flags = flags };
  if (actions) {
    request.cwd = actions->cwd;
    request.actions = actions->actions;
    request.n_actions = actions->count;
  }
  if (attributes) {
    if (attributes->flags & POSIX_SPAWN_SETSID) request.flags |= UL_SPAWN_SETSID;
    if (attributes->flags & POSIX_SPAWN_SETPGROUP) {
      request.flags |= UL_SPAWN_SETPGROUP;
      request.pgroup = attributes->pgroup;
    }
    if (attributes->flags & POSIX_SPAWN_SETSIGMASK) request.sigmask = attributes->sigmask;
    if (attributes->flags & POSIX_SPAWN_SETSIGDEF) request.sigdefault = attributes->sigdefault;
  }
  int child = ul_spawn(&request);
  if (child < 0) return error_number(child);
  if (pid) *pid = child;
  return 0;
}

int posix_spawn(pid_t *pid, const char *path, const posix_spawn_file_actions_t *actions,
                const posix_spawnattr_t *attributes, char *const argv[], char *const envp[]) {
  return spawn(pid, path, 0, actions, attributes, argv, envp);
}

int posix_spawnp(pid_t *pid, const char *file, const posix_spawn_file_actions_t *actions,
                 const posix_spawnattr_t *attributes, char *const argv[], char *const envp[]) {
  return spawn(pid, file, UL_SPAWN_PATH, actions, attributes, argv, envp);
}
