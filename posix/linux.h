#ifndef CLIENT_IDE_LINUX_H
#define CLIENT_IDE_LINUX_H

#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <sys/resource.h>
#include <sys/stat.h>

#define UL_IMPORT(name) __attribute__((import_module("unkernel_linux_v0"), import_name(name)))

#define ERRNO_ABSENT_FROM_WASI 1000

typedef uint32_t ul_address_t;

#define ul_address(pointer) ((ul_address_t)(uintptr_t)(pointer))

enum { UL_IMM, UL_IN, UL_OUT, UL_INOUT };

struct ul_arg {
  uint32_t kind, len;
  uint64_t value;
};

UL_IMPORT("syscall") int64_t ul_syscall(uint32_t number, uint32_t count, ul_address_t arguments);

#define ul_imm(number) ((struct ul_arg){ UL_IMM, 0, (uint64_t)(int64_t)(number) })
#define ul_in(pointer, size) ((struct ul_arg){ UL_IN, size, ul_address(pointer) })
#define ul_out(pointer, size) ((struct ul_arg){ UL_OUT, size, ul_address(pointer) })
#define ul_inout(pointer, size) ((struct ul_arg){ UL_INOUT, size, ul_address(pointer) })
#define ul_null(size) ((struct ul_arg){ UL_IMM, size, 0 })
#define ul_optional(kind, pointer, size) ((pointer) ? kind(pointer, size) : ul_null(size))
#define ul_str(string) ul_in(string, __builtin_strlen(string) + 1)
#define ul_call(number, ...) \
  ul_syscall(number, sizeof((struct ul_arg[]){ __VA_ARGS__ }) / sizeof(struct ul_arg), ul_address(((struct ul_arg[]){ __VA_ARGS__ })))

enum { UL_SPAWN_PATH = 1, UL_SPAWN_SETSID = 2, UL_SPAWN_SETPGROUP = 4 };
enum { UL_DUP2 = 1, UL_CLOSE = 2, UL_OPEN = 3 };

struct ul_action {
  uint32_t op, fd, arg, mode;
  ul_address_t path;
};

struct ul_spawn {
  ul_address_t path, argv, envp, cwd, actions;
  uint32_t n_actions, flags, pgroup;
  uint64_t sigmask, sigdefault;
  uint32_t uid, gid;
  ul_address_t groups;
  uint32_t n_groups;
};
_Static_assert(sizeof(struct ul_spawn) == 64 && sizeof(struct ul_action) == 20, "layout");

UL_IMPORT("spawn") int32_t ul_spawn(ul_address_t request);
UL_IMPORT("start_cwd") int32_t ul_start_cwd(ul_address_t buffer, uint32_t size);

enum {
  SYS_dup = 23,
  SYS_dup3 = 24,
  SYS_fcntl = 25,
  SYS_flock = 32,
  SYS_mknodat = 33,
  SYS_statfs = 43,
  SYS_fstatfs = 44,
  SYS_faccessat = 48,
  SYS_chdir = 49,
  SYS_fchdir = 50,
  SYS_fchmod = 52,
  SYS_fchmodat = 53,
  SYS_fchownat = 54,
  SYS_fchown = 55,
  SYS_openat = 56,
  SYS_pipe2 = 59,
  SYS_ppoll = 73,
  SYS_newfstatat = 79,
  SYS_fstat = 80,
  SYS_getitimer = 102,
  SYS_setitimer = 103,
  SYS_sched_getaffinity = 123,
  SYS_kill = 129,
  SYS_setpriority = 140,
  SYS_getpriority = 141,
  SYS_times = 153,
  SYS_setpgid = 154,
  SYS_getpgid = 155,
  SYS_getsid = 156,
  SYS_setsid = 157,
  SYS_uname = 160,
  SYS_getrusage = 165,
  SYS_umask = 166,
  SYS_getpid = 172,
  SYS_getppid = 173,
  SYS_wait4 = 260,
  SYS_prlimit64 = 261,
};

enum {
  LINUX_EINTR = 4,
  LINUX_ERRNO_LIMIT = 134,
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
  LINUX_O_NOCTTY = 0400,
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
  uint64_t number = -result;
  int converted = number < sizeof wasi_errno ? wasi_errno[number] : 0;
  if (converted) return converted;
  return number < LINUX_ERRNO_LIMIT ? ERRNO_ABSENT_FROM_WASI + number : EINVAL;
}

void run_signal_handlers(void) __attribute__((weak));

static int64_t checked(int64_t result) {
  if (result >= 0) return result;
  if (result == -LINUX_EINTR && run_signal_handlers) run_signal_handlers();
  errno = error_number(result);
  return -1;
}

static int64_t linux_directory(int fd) {
  return fd == AT_FDCWD ? LINUX_AT_FDCWD : fd;
}

static const struct { int wasi, linux; } open_flags[] = {
  { O_CREAT, LINUX_O_CREAT }, { O_EXCL, LINUX_O_EXCL }, { O_TRUNC, LINUX_O_TRUNC }, { O_APPEND, LINUX_O_APPEND },
  { O_NONBLOCK, LINUX_O_NONBLOCK }, { O_DSYNC, LINUX_O_DSYNC }, { O_SYNC, LINUX_O_SYNC },
  { O_DIRECTORY, LINUX_O_DIRECTORY }, { O_NOFOLLOW, LINUX_O_NOFOLLOW },
};
enum { OPEN_FLAGS = sizeof open_flags / sizeof *open_flags };

static uint32_t linux_open_flags(int flags) {
  uint32_t converted = 0;
  if ((flags & O_RDWR) == O_RDWR) converted = LINUX_O_RDWR;
  else if (flags & O_WRONLY) converted = LINUX_O_WRONLY;
  for (int i = 0; i < OPEN_FLAGS; i++)
    if (flags & open_flags[i].wasi) converted |= open_flags[i].linux;
  return converted;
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

static int convert_stat(int64_t result, struct linux_stat *from, struct stat *to) {
  if (checked(result) < 0) return -1;
  *to = (struct stat){
    .st_dev = from->dev, .st_ino = from->ino, .st_nlink = from->nlink, .st_mode = from->mode,
    .st_uid = from->uid, .st_gid = from->gid, .st_rdev = from->rdev, .st_size = from->size,
    .st_blksize = from->blksize, .st_blocks = from->blocks, .st_atim = timespec_of(from->atime),
    .st_mtim = timespec_of(from->mtime), .st_ctim = timespec_of(from->ctime),
  };
  return 0;
}

struct linux_rusage {
  struct linux_time utime, stime;
  int64_t maxrss, ixrss, idrss, isrss, minflt, majflt, nswap, inblock, oublock, msgsnd, msgrcv, nsignals, nvcsw, nivcsw;
};
_Static_assert(sizeof(struct linux_rusage) == 144, "arm64 layout");

static void convert_rusage(struct linux_rusage *from, struct rusage *to) {
  *to = (struct rusage){
    .ru_utime = { from->utime.seconds, from->utime.fraction }, .ru_stime = { from->stime.seconds, from->stime.fraction },
    .ru_maxrss = from->maxrss, .ru_ixrss = from->ixrss, .ru_idrss = from->idrss, .ru_isrss = from->isrss,
    .ru_minflt = from->minflt, .ru_majflt = from->majflt, .ru_nswap = from->nswap, .ru_inblock = from->inblock,
    .ru_oublock = from->oublock, .ru_msgsnd = from->msgsnd, .ru_msgrcv = from->msgrcv, .ru_nsignals = from->nsignals,
    .ru_nvcsw = from->nvcsw, .ru_nivcsw = from->nivcsw,
  };
}

#endif
