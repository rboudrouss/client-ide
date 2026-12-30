#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <spawn.h>
#include <stdarg.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/times.h>
#include <sys/utsname.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include "linux.h"

extern char **environ;

int __real_chdir(const char *path);

static int remember_directory(void) {
  char path[PATH_MAX];
  ssize_t length = readlink("/proc/self/cwd", path, sizeof path - 1);
  if (length < 0) return -1;
  path[length] = 0;
  return __real_chdir(path);
}

int __wrap_chdir(const char *path) {
  return checked(ul_call(SYS_chdir, ul_str(path))) < 0 ? -1 : remember_directory();
}

int fchdir(int fd) {
  return checked(ul_call(SYS_fchdir, ul_imm(fd))) < 0 ? -1 : remember_directory();
}

__attribute__((constructor(101))) static void start_in_working_directory(void) {
  int size = ul_start_cwd(0, 0);
  if (size <= 1) return;
  char *path = malloc(size);
  if (path && ul_start_cwd(ul_address(path), size) == size) __real_chdir(path);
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
                         ul_imm(linux_open_flags(flags) | LINUX_O_CLOEXEC | LINUX_O_NOCTTY), ul_imm(mode)));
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

int __wrap_dup3(int fd, int target, int flags) {
  return checked(ul_call(SYS_dup3, ul_imm(fd), ul_imm(target), ul_imm(flags)));
}

int __wrap_pipe2(int fds[2], int flags) {
  return checked(ul_call(SYS_pipe2, ul_out(fds, 2 * sizeof *fds), ul_imm(linux_open_flags(flags) | LINUX_O_CLOEXEC)));
}

int __wrap_pipe(int fds[2]) {
  return __wrap_pipe2(fds, 0);
}

pid_t getpid(void) {
  return ul_syscall(SYS_getpid, 0, 0);
}

pid_t getppid(void) {
  return ul_syscall(SYS_getppid, 0, 0);
}

pid_t getpgid(pid_t pid) {
  return checked(ul_call(SYS_getpgid, ul_imm(pid)));
}

pid_t getpgrp(void) {
  return getpgid(0);
}

int setpgid(pid_t pid, pid_t group) {
  return checked(ul_call(SYS_setpgid, ul_imm(pid), ul_imm(group)));
}

pid_t getsid(pid_t pid) {
  return checked(ul_call(SYS_getsid, ul_imm(pid)));
}

pid_t setsid(void) {
  return checked(ul_syscall(SYS_setsid, 0, 0));
}

int getpriority(int which, id_t who) {
  int64_t result = checked(ul_call(SYS_getpriority, ul_imm(which), ul_imm(who)));
  return result < 0 ? -1 : 20 - result;
}

int setpriority(int which, id_t who, int priority) {
  return checked(ul_call(SYS_setpriority, ul_imm(which), ul_imm(who), ul_imm(priority)));
}

int nice(int increment) {
  int priority = getpriority(PRIO_PROCESS, 0) + increment;
  return setpriority(PRIO_PROCESS, 0, priority) ? -1 : getpriority(PRIO_PROCESS, 0);
}

clock_t times(struct tms *times) {
  return checked(ul_call(SYS_times, ul_out(times, sizeof *times)));
}

clock_t clock(void) {
  struct rusage usage;
  if (getrusage(RUSAGE_SELF, &usage)) return -1;
  int64_t microseconds = (usage.ru_utime.tv_sec + usage.ru_stime.tv_sec) * 1000000ll + usage.ru_utime.tv_usec + usage.ru_stime.tv_usec;
  return microseconds * (CLOCKS_PER_SEC / 1000000);
}

int __wrap_uname(struct utsname *name) {
  return checked(ul_call(SYS_uname, ul_out(name, sizeof *name)));
}

static long count_processors(void) {
  uint64_t processors[16] = { 0 };
  long count = 0;
  if (checked(ul_call(SYS_sched_getaffinity, ul_imm(0), ul_imm(sizeof processors), ul_out(processors, sizeof processors))) < 0) return -1;
  for (int i = 0; i < 16; i++) count += __builtin_popcountll(processors[i]);
  return count;
}

long __real_sysconf(int name);
long __wrap_sysconf(int name) {
  struct rlimit limit;
  switch (name) {
    case _SC_NPROCESSORS_CONF: case _SC_NPROCESSORS_ONLN: return count_processors();
    case _SC_CLK_TCK: return 100;
    case _SC_OPEN_MAX: return getrlimit(RLIMIT_NOFILE, &limit) ? -1 : (long)limit.rlim_cur;
    default: return __real_sysconf(name);
  }
}

int getrlimit(int resource, struct rlimit *limit) {
  return checked(ul_call(SYS_prlimit64, ul_imm(0), ul_imm(resource), ul_imm(0), ul_out(limit, sizeof *limit)));
}

int setrlimit(int resource, const struct rlimit *limit) {
  return checked(ul_call(SYS_prlimit64, ul_imm(0), ul_imm(resource), ul_in(limit, sizeof *limit), ul_imm(0)));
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
  for (int i = 0; i < actions->count; i++) free((char *)(uintptr_t)actions->actions[i].path);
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
  int error = add_action(actions, (struct ul_action){ UL_OPEN, fd, linux_open_flags(flags), mode, ul_address(copy) });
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

int posix_spawnattr_setsigdefault(posix_spawnattr_t *attributes, const sigset_t *signals) {
  attributes->sigdefault = *signals;
  return 0;
}

int posix_spawnattr_setsigmask(posix_spawnattr_t *attributes, const sigset_t *signals) {
  attributes->sigmask = *signals;
  return 0;
}

static int spawn(pid_t *pid, const char *path, uint32_t flags, const posix_spawn_file_actions_t *actions,
                 const posix_spawnattr_t *attributes, char *const argv[], char *const envp[]) {
  static char *const empty[] = { NULL };
  struct ul_spawn request = {
    .path = ul_address(path), .argv = ul_address(argv), .envp = ul_address(envp ? envp : empty), .flags = flags,
  };
  if (actions) {
    request.cwd = ul_address(actions->cwd);
    request.actions = ul_address(actions->actions);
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
  int child = ul_spawn(ul_address(&request));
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

int system(const char *command) {
  pid_t pid;
  int status;
  if (!command) return 1;
  int error = posix_spawn(&pid, "/bin/sh", NULL, NULL, (char *[]){ "sh", "-c", (char *)command, NULL }, environ);
  if (error) {
    errno = error;
    return -1;
  }
  while (waitpid(pid, &status, 0) < 0)
    if (errno != EINTR) return -1;
  return status;
}

static volatile pid_t replacement;

static void pass_to_replacement(int signal) {
  kill(replacement, signal);
}

static int become(const char *file, uint32_t flags, char *const argv[], char *const envp[]) {
  static const int passed_to_child[] = { SIGHUP, SIGTERM, SIGUSR1, SIGUSR2, SIGCONT };
  pid_t pid;
  int status, error = spawn(&pid, file, flags, NULL, NULL, argv, envp);
  if (error) {
    errno = error;
    return -1;
  }
  replacement = pid;
  signal(SIGINT, SIG_IGN);
  signal(SIGQUIT, SIG_IGN);
  for (size_t i = 0; i < sizeof passed_to_child / sizeof *passed_to_child; i++) signal(passed_to_child[i], pass_to_replacement);
  while (waitpid(pid, &status, 0) < 0 && errno == EINTR);
  if (WIFSIGNALED(status)) {
    signal(WTERMSIG(status), SIG_DFL);
    kill(getpid(), WTERMSIG(status));
  }
  _Exit(WEXITSTATUS(status));
}

int execve(const char *path, char *const argv[], char *const envp[]) {
  return become(path, 0, argv, envp);
}

int execv(const char *path, char *const argv[]) {
  return become(path, 0, argv, environ);
}

int execvp(const char *file, char *const argv[]) {
  return become(file, UL_SPAWN_PATH, argv, environ);
}
