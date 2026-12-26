#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

static int failures;

static void check(int passed, const char *name) {
  if (!passed) failures++;
  printf("%s %s%s%s\n", passed ? "ok  " : "FAIL", name, passed ? "" : ": ", passed ? "" : strerror(errno));
}

static int run(const char *file, char *const argv[], const posix_spawn_file_actions_t *actions, char *const envp[]) {
  pid_t pid;
  int status, error = posix_spawnp(&pid, file, actions, NULL, argv, envp);
  if (error) return -error;
  return waitpid(pid, &status, 0) == pid && WIFEXITED(status) ? WEXITSTATUS(status) : 1000 + WTERMSIG(status);
}

static int shell(const char *command) {
  return run("sh", (char *[]){ "sh", "-c", (char *)command, NULL }, NULL, environ);
}

static int file_has(const char *path, const char *expected) {
  char content[100] = "";
  int fd = open(path, O_RDONLY);
  if (fd < 0) return 0;
  read(fd, content, sizeof content - 1);
  close(fd);
  return !strcmp(content, expected);
}

int main(int argc, char **argv) {
  char path[200];
  struct stat info;
  struct rusage usage;
  int fds[2], status;
  pid_t pid;

  if (argc > 1) return atoi(argv[1]);

  check(getcwd(path, sizeof path) && !strcmp(path, getenv("PWD")), "starts in the caller's directory");
  umask(022);
  int fd = open("program", O_WRONLY | O_CREAT | O_TRUNC, 0777);
  check(fd >= 0 && write(fd, "#!/bin/sh\necho ran $1\n", 22) == 22 && !close(fd), "open creates a file");
  check(!stat("program", &info) && (info.st_mode & 07777) == 0755 && info.st_size == 22, "open applies the mode and the umask");
  check(info.st_blksize > 0 && info.st_nlink == 1 && S_ISREG(info.st_mode), "stat gives Linux's fields");
  check(!access("program", X_OK), "access sees an executable file");
  check(!chmod("program", 0644) && access("program", X_OK) && errno == EACCES, "chmod makes it not executable");
  check(open("program", O_WRONLY | O_CREAT | O_EXCL, 0666) < 0 && errno == EEXIST, "O_EXCL refuses an existing file");
  check(open("missing", O_RDONLY) < 0 && errno == ENOENT, "a missing file is ENOENT");
  check(shell("exit 42") == 42, "spawn gives the exit status");
  check(run("no-such-program", (char *[]){ "x", NULL }, NULL, environ) == -ENOENT, "a missing program is ENOENT");
  check(run(argv[0], (char *[]){ argv[0], "7", NULL }, NULL, environ) == 7, "a WASI program starts another");

  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_addopen(&actions, 1, "output", O_WRONLY | O_CREAT | O_TRUNC, 0666);
  posix_spawn_file_actions_adddup2(&actions, 1, 2);
  check(!run("sh", (char *[]){ "sh", "-c", "echo $NAME; echo error >&2", NULL }, &actions, (char *[]){ "NAME=value", "PATH=/bin", NULL })
        && file_has("output", "value\nerror\n"), "spawn redirects and sets the environment");
  posix_spawn_file_actions_destroy(&actions);

  check(!pipe(fds), "pipe");
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, fds[1], 1);
  check(!posix_spawnp(&pid, "echo", &actions, NULL, (char *[]){ "echo", "piped", NULL }, environ), "spawn into a pipe");
  close(fds[1]);
  char content[20] = "";
  check(read(fds[0], content, sizeof content) == 6 && !strcmp(content, "piped\n") && !read(fds[0], content, 1), "read a child's output");
  check(wait4(pid, &status, 0, &usage) == pid && !status, "wait4");
  posix_spawn_file_actions_destroy(&actions);

  check(!posix_spawnp(&pid, "sleep", NULL, NULL, (char *[]){ "sleep", "100", NULL }, environ) && !waitpid(pid, &status, WNOHANG), "WNOHANG does not wait");
  check(!kill(pid, SIGKILL) && waitpid(pid, &status, 0) == pid && WIFSIGNALED(status) && WTERMSIG(status) == SIGKILL, "a killed child reports its signal");
  check(waitpid(-1, &status, 0) < 0 && errno == ECHILD, "no child left is ECHILD");

  mkdir("directory", 0777);
  check(!chdir("directory") && !shell("pwd > ../output") && getcwd(path, sizeof path) && strcat(path, "\n") && file_has("../output", path),
        "a child starts in the current directory");
  struct rlimit limit;
  check(!getrlimit(RLIMIT_NOFILE, &limit) && limit.rlim_cur >= 256 && limit.rlim_cur <= limit.rlim_max, "getrlimit");
  check(getpid() > 1 && getppid() > 1, "getpid");
  return failures > 0;
}
