#include <errno.h>
#include <fcntl.h>
#include <grp.h>
#include <linux_errno.h>
#include <netdb.h>
#include <poll.h>
#include <pthread.h>
#include <pty.h>
#include <pwd.h>
#include <signal.h>
#include <sys/time.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <arpa/inet.h>
#include <sys/file.h>
#include <sys/ioctl.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/un.h>
#include <sys/utsname.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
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

static volatile sig_atomic_t caught;

static void catch(int signal) {
  caught = signal;
}

static void die_when_unblocked(void) {
  sigset_t set;
  sigemptyset(&set);
  sigaddset(&set, SIGTERM);
  sigprocmask(SIG_BLOCK, &set, NULL);
  kill(getpid(), SIGTERM);
  usleep(10000);
  sigprocmask(SIG_UNBLOCK, &set, NULL);
}

static double now(void) {
  struct timespec time;
  clock_gettime(CLOCK_MONOTONIC, &time);
  return time.tv_sec + time.tv_nsec / 1e9;
}

static void check_files(void) {
  struct stat info;
  struct statvfs space;
  int fds[2];
  int fd = open("locked", O_RDWR | O_CREAT, 0666);
  check(fcntl(fd, F_GETFD) == FD_CLOEXEC && !fcntl(fd, F_SETFD, 0) && !fcntl(fd, F_GETFD), "FD_CLOEXEC is set, then removed");
  check((fcntl(fd, F_GETFL) & O_ACCMODE) == O_RDWR && !fcntl(fd, F_SETFL, O_NONBLOCK | O_APPEND)
        && (fcntl(fd, F_GETFL) & (O_NONBLOCK | O_APPEND)) == (O_NONBLOCK | O_APPEND), "the flags of a descriptor");
  int copy = fcntl(fd, F_DUPFD, 50);
  check(copy >= 50 && !close(copy), "F_DUPFD");
  struct flock lock = { .l_type = F_WRLCK, .l_whence = SEEK_SET };
  check(!fcntl(fd, F_SETLK, &lock) && !flock(fd, LOCK_EX | LOCK_NB), "locks");
  close(fd);
  check(!mkfifo("fifo", 0600) && !stat("fifo", &info) && S_ISFIFO(info.st_mode), "mkfifo");
  check(!statvfs("/", &space) && space.f_blocks > 0 && space.f_bsize >= 512, "statvfs");
  int directory = open("/usr/bin", O_RDONLY | O_DIRECTORY), back = open(".", O_RDONLY | O_DIRECTORY);
  char path[200];
  check(!fchdir(directory) && getcwd(path, sizeof path) && !strcmp(path, "/usr/bin") && !fchdir(back), "fchdir");
  check(!chdir("/usr/bin") && !chdir("..") && !chdir("./lib/..") && getcwd(path, sizeof path) && !strcmp(path, "/usr") && !fchdir(back), "chdir to a parent");
  close(directory);
  close(back);
  pipe(fds);
  struct pollfd polled = { fds[0], POLLIN, 0 };
  double start = now();
  check(!poll(&polled, 1, 50) && now() - start > 0.045, "poll waits");
  write(fds[1], "x", 1);
  fd_set readable;
  FD_ZERO(&readable);
  FD_SET(fds[0], &readable);
  check(poll(&polled, 1, -1) == 1 && polled.revents == POLLIN && select(fds[0] + 1, &readable, NULL, NULL, NULL) == 1 && FD_ISSET(fds[0], &readable),
        "poll and select see data");
  close(fds[1]);
  read(fds[0], path, 1);
  check(poll(&polled, 1, -1) == 1 && polled.revents & POLLHUP, "poll sees a closed pipe");
  close(fds[0]);
}

static void check_signals(void) {
  char command[60], byte;
  int fds[2];
  struct sigaction action = { .sa_handler = catch }, previous;
  check(!sigaction(SIGUSR1, &action, &previous) && previous.sa_handler == SIG_DFL, "sigaction");
  check(!raise(SIGUSR1) && caught == SIGUSR1, "raise calls the handler");
  caught = 0;
  pipe(fds);
  snprintf(command, sizeof command, "(sleep 0.3; kill -USR1 %d) &", getpid());
  shell(command);
  double start = now();
  check(read(fds[0], &byte, 1) < 0 && errno == EINTR && caught == SIGUSR1 && now() - start < 5, "a signal interrupts read");
  caught = 0;
  shell(command);
  while (!caught && usleep(50000) >= 0 && now() - start < 10);
  check(caught == SIGUSR1, "a signal interrupts usleep");
#ifdef _REENTRANT
  caught = 0;
  start = now();
  shell(command);
  while (!caught && now() - start < 10);
  check(caught == SIGUSR1, "a signal interrupts a computation");
#endif
  start = now();
  check(!usleep(30000) && now() - start >= 0.03 && now() - start < 1, "usleep waits");
  close(fds[0]);
  close(fds[1]);
  sigset_t set;
  sigemptyset(&set);
  sigaddset(&set, SIGUSR1);
  caught = 0;
  sigprocmask(SIG_BLOCK, &set, NULL);
  snprintf(command, sizeof command, "kill -USR1 %d", getpid());
  shell(command);
  usleep(100000);
  check(!caught && !sigprocmask(SIG_UNBLOCK, &set, NULL) && caught == SIGUSR1, "a blocked signal waits");
  sigemptyset(&set);
  sigaddset(&set, SIGUSR2);
  sigaddset(&set, SIGCHLD);
  sigprocmask(SIG_BLOCK, &set, NULL);
  int waited, status;
  kill(getpid(), SIGUSR2);
  check(!sigpending(&previous.sa_mask) && sigismember(&previous.sa_mask, SIGUSR2) && !sigwait(&set, &waited) && waited == SIGUSR2, "sigpending and sigwait");
  pid_t pid;
  posix_spawnp(&pid, "sleep", NULL, NULL, (char *[]){ "sleep", "0.2", NULL }, environ);
  check(!sigwait(&set, &waited) && waited == SIGCHLD && waitpid(pid, &status, 0) == pid, "sigwait waits for a child");
  sigprocmask(SIG_UNBLOCK, &set, NULL);
  signal(SIGALRM, catch);
  start = now();
  check(!setitimer(ITIMER_REAL, &(struct itimerval){ .it_value.tv_usec = 200000 }, NULL) && pause() < 0 && errno == EINTR && caught == SIGALRM && now() - start >= 0.2 && now() - start < 5, "setitimer and pause");
  check(!alarm(9) && alarm(0) == 9 && !alarm(0), "alarm says what was left");
  check(signal(SIGUSR1, SIG_IGN) == catch && !shell(command) && !usleep(1000), "an ignored signal does nothing");
}

#ifdef _REENTRANT
static void *block_all(void *argument) {
  sigset_t all, blocked;
  sigfillset(&all);
  pthread_sigmask(SIG_SETMASK, &all, NULL);
  pthread_sigmask(SIG_SETMASK, NULL, &blocked);
  *(int *)argument = sigismember(&blocked, SIGTERM);
  return NULL;
}

static void check_masks_of_threads(void) {
  pthread_t thread;
  sigset_t blocked;
  int is_blocked = 0;
  check(!pthread_create(&thread, NULL, block_all, &is_blocked) && !pthread_join(thread, NULL) && is_blocked
        && !sigprocmask(SIG_BLOCK, NULL, &blocked) && !sigismember(&blocked, SIGTERM), "a thread blocks signals for itself");
}

static void *copy_into_new_memory(void *argument) {
  enum { BLOCKS = 400, SIZE = 60000 };
  static char source[SIZE];
  char *blocks[BLOCKS];
  for (int i = 0; i < BLOCKS; i++) memcpy(blocks[i] = malloc(SIZE), source, SIZE);
  for (int i = 0; i < BLOCKS; i++) free(blocks[i]);
  return NULL;
}

static void check_memory_of_threads(void) {
  pthread_t threads[8];
  for (int i = 0; i < 8; i++) pthread_create(&threads[i], NULL, copy_into_new_memory, NULL);
  for (int i = 0; i < 8; i++) pthread_join(threads[i], NULL);
  check(1, "threads use the memory that others obtained");
}

static _Atomic(char *) newest;
static _Atomic int writes_nothing;

static void *write_newest(void *argument) {
  while (!newest) usleep(10);
  if (write(*(int *)argument, newest, 1) != 1) writes_nothing = 1;
  return NULL;
}

static long microseconds(void) {
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  return now.tv_sec * 1000000 + now.tv_nsec / 1000;
}

static void check_memory_that_grows(void) {
  int nowhere = open("/dev/null", O_WRONLY);
  for (int round = 0; round < 400; round++) {
    pthread_t thread;
    newest = NULL;
    pthread_create(&thread, NULL, write_newest, &nowhere);
    for (long start = microseconds(); microseconds() - start < round * 5;);
    newest = (char *)(__builtin_wasm_memory_grow(0, 1) * 65536);
    pthread_join(thread, NULL);
  }
  close(nowhere);
  check(!writes_nothing, "a thread that starts sees the memory that another obtains meanwhile");
}
#else
static void check_masks_of_threads(void) {}
static void check_memory_of_threads(void) {}
static void check_memory_that_grows(void) {}
#endif

static void check_sockets(void) {
  int pair[2], one = 1;
  char text[INET6_ADDRSTRLEN];
  check(!socketpair(AF_UNIX, SOCK_STREAM, 0, pair) && send(pair[0], "pair", 4, 0) == 4 && recv(pair[1], text, sizeof text, 0) == 4 && !memcmp(text, "pair", 4), "socketpair");
  close(pair[0]);
  close(pair[1]);
  int server = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0), client = socket(AF_INET, SOCK_STREAM, 0);
  struct sockaddr_in address = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK) }, peer;
  socklen_t size = sizeof address;
  check(!setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one) && !bind(server, (struct sockaddr *)&address, size) && !listen(server, 1)
        && !getsockname(server, (struct sockaddr *)&address, &size) && address.sin_port, "a listening TCP socket");
  check(!connect(client, (struct sockaddr *)&address, sizeof address), "connect");
  size = sizeof peer;
  int accepted = accept(server, (struct sockaddr *)&peer, &size);
  check(accepted >= 0 && peer.sin_family == AF_INET && inet_ntop(AF_INET, &peer.sin_addr, text, sizeof text) && !strcmp(text, "127.0.0.1"), "accept");
  struct iovec parts[2] = { { "scat", 4 }, { "tered", 5 } };
  struct msghdr message = { .msg_iov = parts, .msg_iovlen = 2 };
  check(sendmsg(client, &message, 0) == 9 && recv(accepted, text, 9, MSG_WAITALL) == 9 && !memcmp(text, "scattered", 9), "sendmsg");
  check(!shutdown(client, SHUT_WR) && !recv(accepted, text, 1, 0), "shutdown");
  close(accepted);
  close(client);
  struct timeval timeout = { 2, 500000 };
  size = sizeof timeout;
  check(!setsockopt(server, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout) && !(timeout = (struct timeval){ 0 }).tv_sec
        && !getsockopt(server, SOL_SOCKET, SO_RCVTIMEO, &timeout, &size) && timeout.tv_sec == 2 && timeout.tv_usec == 500000, "a socket's timeout");
  close(server);
  client = socket(AF_INET, SOCK_STREAM, 0);
  check(connect(client, (struct sockaddr *)&address, sizeof address) && errno == ECONNREFUSED, "a refused connection");
  close(client);

  struct addrinfo hints = { .ai_family = AF_INET, .ai_socktype = SOCK_STREAM }, *found;
  check(!getaddrinfo("localhost", "http", &hints, &found) && ntohs(((struct sockaddr_in *)found->ai_addr)->sin_port) == 80, "getaddrinfo finds localhost and a service");
  freeaddrinfo(found);
  check(!getaddrinfo("localhost.localdomain", "81", &hints, &found) && !getnameinfo(found->ai_addr, found->ai_addrlen, text, sizeof text, NULL, 0, NI_NUMERICHOST)
        && !strcmp(text, "127.0.0.1"), "getaddrinfo reads /etc/hosts");
  check(getaddrinfo("no-such-host.invalid", NULL, &hints, &found) == EAI_NONAME, "an unknown host");
}

static void check_system(void) {
  struct utsname name;
  struct termios settings;
  int status = system("exit 3");
  check(WIFEXITED(status) && WEXITSTATUS(status) == 3, "system");
  check(!uname(&name) && !strcmp(name.sysname, "Linux") && !strcmp(name.machine, "aarch64"), "uname");
  check(sysconf(_SC_NPROCESSORS_ONLN) > 0, "the number of processors");
  struct passwd *user = getpwuid(getuid());
  check(user && !strcmp(user->pw_name, "user") && !strcmp(user->pw_dir, getenv("HOME")) && getpwnam("nobody") && !getpwnam("missing"), "users");
  struct group *group = getgrnam("root");
  check(group && !group->gr_gid && !strcmp(group->gr_mem[0], "root"), "groups");
  check(getpgid(0) > 0 && getsid(0) >= 0, "process groups");

  int terminal, side;
  char path[32];
  check(!openpty(&terminal, &side, path, NULL, NULL), "openpty");
  struct winsize size = { 40, 100 }, read_size;
  check(isatty(side) && !strcmp(ttyname(side), path) && !ioctl(side, TIOCSWINSZ, &size) && !ioctl(terminal, TIOCGWINSZ, &read_size) && read_size.ws_col == 100, "a terminal's size");
  check(!tcgetattr(side, &settings) && settings.c_lflag & ICANON, "tcgetattr");
  cfmakeraw(&settings);
  check(!tcsetattr(side, TCSANOW, &settings) && !tcgetattr(side, &settings) && !(settings.c_lflag & ICANON) && settings.c_cc[VMIN] == 1, "tcsetattr");
  int null = open("/dev/null", O_RDWR);
  check(!isatty(null) && errno == ENOTTY, "/dev/null is not a terminal");
}

int main(int argc, char **argv) {
  char path[200];
  struct stat info;
  struct rusage usage;
  int fds[2], status;
  pid_t pid;

  if (argc > 2) return execvp(argv[1], argv + 1);
  if (argc > 1 && !strcmp(argv[1], "abort")) abort();
  if (argc > 1 && !strcmp(argv[1], "blocked")) die_when_unblocked();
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

  check(!linux_errno(0) && linux_errno(ENOENT) == 2 && linux_errno(EHOSTDOWN) == 112 && errno_from_linux(2) == ENOENT && errno_from_linux(112) == EHOSTDOWN
        && !strcmp(strerror(EHOSTDOWN), "Host is down") && !strcmp(strerror(ENOENT), "No such file or directory"), "Linux's error numbers");
  check(run(argv[0], (char *[]){ argv[0], "abort", NULL }, NULL, environ) == 1000 + SIGABRT, "abort kills with SIGABRT");
  check(run(argv[0], (char *[]){ argv[0], "blocked", NULL }, NULL, environ) == 1000 + SIGTERM, "a fatal signal kills once it is unblocked");
  check(run(argv[0], (char *[]){ argv[0], "sh", "-c", "exit 9", NULL }, NULL, environ) == 9, "exec gives the new program's exit status");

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
  struct rlimit raised = { limit.rlim_max, limit.rlim_max };
  check(!setrlimit(RLIMIT_NOFILE, &raised) && !getrlimit(RLIMIT_NOFILE, &limit) && limit.rlim_cur == limit.rlim_max && !shell("[ $(ulimit -n) = $(ulimit -Hn) ]"),
        "more descriptors");
  raised.rlim_cur = 100;
  check(setrlimit(RLIMIT_NOFILE, &raised) && errno == EPERM, "never fewer");
  check(getpid() > 1 && getppid() > 1, "getpid");
  check_files();
  check_signals();
  check_masks_of_threads();
  check_memory_of_threads();
  check_memory_that_grows();
  check_sockets();
  check_system();
  return failures > 0;
}
