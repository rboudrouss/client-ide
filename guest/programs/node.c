#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/vm_sockets.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/signalfd.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>

#define LINUX_NODE "/usr/bin/node"
#define HOST_PORT 0x4e4f44
#define MAX_CHILDREN 1024
#define INPUT_SIZE (1 << 16)

enum { HELLO = 1, INPUT, WINDOW, SIGNAL, SPAWNED, ENDED };
enum { OUTPUT = 1, ERRORS, READ_INPUT, RAW_MODE, CATCH, SPAWN, KILL, EXIT, USE_LINUX };
enum { INHERITED = 0, IGNORED = 1, CONNECTED = 2 };

extern char **environ;
static int host;
static struct termios original;
static int is_raw;
static struct { uint32_t id; pid_t pid; } children[MAX_CHILDREN];

struct message {
  uint8_t *data;
  size_t size, capacity;
};

struct reader {
  uint8_t *next;
};

static void leave(int code) {
  if (is_raw) tcsetattr(0, TCSADRAIN, &original);
  _exit(code);
}

static int transfer(int fd, uint8_t *data, size_t size, int writing) {
  while (size) {
    ssize_t count = writing ? write(fd, data, size) : read(fd, data, size);
    if (count < 0 && errno == EAGAIN) {
      poll(&(struct pollfd){ .fd = fd, .events = writing ? POLLOUT : POLLIN }, 1, -1);
      continue;
    }
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return -1;
    data += count;
    size -= count;
  }
  return 0;
}

static void append(struct message *message, const void *data, size_t size) {
  if (message->size + size > message->capacity) {
    message->capacity = (message->size + size) * 2;
    if (!(message->data = realloc(message->data, message->capacity))) abort();
  }
  memcpy(message->data + message->size, data, size);
  message->size += size;
}

static void append32(struct message *message, uint32_t value) { append(message, &value, sizeof value); }
static void append_text(struct message *message, const char *text) { append(message, text, strlen(text) + 1); }

static void start(struct message *message, uint32_t type) {
  message->size = 0;
  append32(message, 0);
  append32(message, type);
}

static void send_message(struct message *message) {
  uint32_t size = message->size - sizeof size;
  memcpy(message->data, &size, sizeof size);
  if (transfer(host, message->data, message->size, 1)) leave(1);
}

static uint32_t take32(struct reader *reader) {
  uint32_t value;
  memcpy(&value, reader->next, sizeof value);
  reader->next += sizeof value;
  return value;
}

static char *take_text(struct reader *reader) {
  char *text = (char *)reader->next;
  reader->next += strlen(text) + 1;
  return text;
}

static char **take_texts(struct reader *reader) {
  uint32_t count = take32(reader);
  char **texts = calloc(count + 1, sizeof *texts);
  for (uint32_t i = 0; i < count; i++) texts[i] = take_text(reader);
  return texts;
}

static int connect_host(uint32_t port) {
  struct sockaddr_vm address = { .svm_family = AF_VSOCK, .svm_cid = VMADDR_CID_HOST, .svm_port = port };
  int connection = socket(AF_VSOCK, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (connection < 0 || connect(connection, (struct sockaddr *)&address, sizeof address)) return -1;
  return connection;
}

static void append_window(struct message *message) {
  struct winsize size = { 0 };
  if (ioctl(1, TIOCGWINSZ, &size) && ioctl(2, TIOCGWINSZ, &size)) ioctl(0, TIOCGWINSZ, &size);
  append32(message, size.ws_row);
  append32(message, size.ws_col);
}

static void send_hello(struct message *message, char **arguments) {
  start(message, HELLO);
  append32(message, isatty(0) | isatty(1) << 1 | isatty(2) << 2);
  append_window(message);
  append32(message, getpid());
  append32(message, getppid());
  append32(message, getuid());
  char *directory = getcwd(NULL, 0);
  append_text(message, directory ? directory : "/");
  char **lists[] = { arguments, environ };
  for (int i = 0; i < 2; i++) {
    char **list = lists[i];
    uint32_t count = 0;
    while (list[count]) count++;
    append32(message, count);
    for (uint32_t item = 0; item < count; item++) append_text(message, list[item]);
  }
  send_message(message);
}

static void set_raw(int raw) {
  if (raw == is_raw) return;
  if (raw) {
    if (tcgetattr(0, &original)) return;
    struct termios changed = original;
    changed.c_iflag &= ~(BRKINT | ICRNL | INPCK | ISTRIP | IXON);
    changed.c_oflag |= ONLCR;
    changed.c_cflag |= CS8;
    changed.c_lflag &= ~(ECHO | ICANON | IEXTEN | ISIG);
    changed.c_cc[VMIN] = 1;
    changed.c_cc[VTIME] = 0;
    tcsetattr(0, TCSADRAIN, &changed);
  } else {
    tcsetattr(0, TCSADRAIN, &original);
  }
  is_raw = raw;
}

static void become(struct reader *reader) {
  int detached = take32(reader);
  uint32_t count = take32(reader);
  int fds[count];
  for (uint32_t i = 0; i < count; i++) {
    uint32_t kind = take32(reader), value = take32(reader);
    int source = kind == INHERITED ? (int)value : kind == IGNORED ? open("/dev/null", O_RDWR | O_CLOEXEC) : connect_host(value);
    fds[i] = fcntl(source, F_DUPFD_CLOEXEC, 64);
    if (fds[i] < 0) return;
  }
  for (uint32_t i = 0; i < count; i++) dup2(fds[i], i);
  char *directory = take_text(reader), *file = take_text(reader);
  char **arguments = take_texts(reader), **environment = take_texts(reader);
  if (detached) setsid();
  if (chdir(directory)) return;
  sigset_t none;
  sigemptyset(&none);
  sigprocmask(SIG_SETMASK, &none, NULL);
  signal(SIGPIPE, SIG_DFL);
  environ = environment;
  execvp(file, arguments);
}

static void spawn(struct message *message, struct reader *reader) {
  uint32_t id = take32(reader);
  int failure[2], error = 0, slot = 0;
  while (slot < MAX_CHILDREN && children[slot].pid) slot++;
  pid_t pid = -1;
  if (slot == MAX_CHILDREN) error = EAGAIN;
  else if (pipe2(failure, O_CLOEXEC)) error = errno;
  else if ((pid = fork()) < 0) error = errno;
  else if (!pid) {
    become(reader);
    error = errno;
    if (write(failure[1], &error, sizeof error) < 0) _exit(126);
    _exit(127);
  } else {
    close(failure[1]);
    if (read(failure[0], &error, sizeof error) > 0) waitpid(pid, NULL, 0);
    else children[slot].id = id, children[slot].pid = pid;
    close(failure[0]);
  }
  start(message, SPAWNED);
  append32(message, id);
  append32(message, error);
  append32(message, pid);
  send_message(message);
}

static void report_ended(struct message *message) {
  for (int slot = 0; slot < MAX_CHILDREN; slot++) {
    int status;
    if (!children[slot].pid || waitpid(children[slot].pid, &status, WNOHANG) <= 0) continue;
    children[slot].pid = 0;
    start(message, ENDED);
    append32(message, children[slot].id);
    append32(message, WIFSIGNALED(status) ? WTERMSIG(status) : 0);
    append32(message, WIFEXITED(status) ? WEXITSTATUS(status) : 0);
    send_message(message);
  }
}

static void use_linux(char **arguments) {
  set_raw(0);
  sigset_t none;
  sigemptyset(&none);
  sigprocmask(SIG_SETMASK, &none, NULL);
  signal(SIGPIPE, SIG_DFL);
  arguments[0] = LINUX_NODE;
  execv(LINUX_NODE, arguments);
  _exit(127);
}

int main(int count, char **arguments) {
  (void)count;
  struct message message = { 0 }, received = { 0 };
  const char *wanted = getenv("CLIENT_IDE_NODE");
  if ((wanted && !strcmp(wanted, "linux")) || !getuid() || (host = connect_host(HOST_PORT)) < 0) use_linux(arguments);
  for (int number = 1; number < NSIG; number++) signal(number, number == SIGPIPE ? SIG_IGN : SIG_DFL);
  sigset_t caught;
  sigemptyset(&caught);
  sigaddset(&caught, SIGCHLD);
  sigaddset(&caught, SIGWINCH);
  sigprocmask(SIG_BLOCK, &caught, NULL);
  int signals = signalfd(-1, &caught, SFD_CLOEXEC | SFD_NONBLOCK);
  send_hello(&message, arguments);

  struct pollfd sources[] = { { .fd = host, .events = POLLIN }, { .fd = signals, .events = POLLIN }, { .fd = -1, .events = POLLIN } };
  for (;;) {
    if (poll(sources, 3, -1) < 0) continue;
    if (sources[1].revents) {
      struct signalfd_siginfo info;
      while (read(signals, &info, sizeof info) == sizeof info) {
        if (info.ssi_signo == SIGCHLD) report_ended(&message);
        else if (info.ssi_signo == SIGWINCH) start(&message, WINDOW), append_window(&message), send_message(&message);
        else start(&message, SIGNAL), append32(&message, info.ssi_signo), send_message(&message);
      }
    }
    if (sources[2].revents) {
      uint8_t data[INPUT_SIZE];
      ssize_t size = read(0, data, sizeof data);
      if (size >= 0 || (errno != EAGAIN && errno != EINTR)) {
        start(&message, INPUT);
        if (size > 0) append(&message, data, size);
        send_message(&message);
        if (size <= 0) sources[2].fd = -1;
      }
    }
    if (!sources[0].revents) continue;
    uint32_t size;
    if (transfer(host, (uint8_t *)&size, sizeof size, 0)) leave(1);
    received.size = 0;
    if (size + 1 > received.capacity && !(received.data = realloc(received.data, received.capacity = size + 1))) abort();
    if (transfer(host, received.data, size, 0)) leave(1);
    struct reader reader = { received.data };
    uint32_t type = take32(&reader);
    switch (type) {
      case OUTPUT:
      case ERRORS: transfer(type, reader.next, size - sizeof type, 1); break;
      case READ_INPUT: sources[2].fd = take32(&reader) ? 0 : -1; break;
      case RAW_MODE: set_raw(take32(&reader)); break;
      case CATCH: {
        int number = take32(&reader);
        sigset_t one;
        sigemptyset(&one);
        sigaddset(&one, number);
        int catching = take32(&reader);
        if (catching) sigaddset(&caught, number);
        else sigdelset(&caught, number);
        if (catching) sigprocmask(SIG_BLOCK, &one, NULL);
        signalfd(signals, &caught, 0);
        if (!catching) sigprocmask(SIG_UNBLOCK, &one, NULL);
        break;
      }
      case SPAWN: spawn(&message, &reader); break;
      case KILL: {
        pid_t pid = take32(&reader);
        kill(pid, take32(&reader));
        break;
      }
      case EXIT: leave(take32(&reader));
      case USE_LINUX: use_linux(arguments);
    }
  }
}
