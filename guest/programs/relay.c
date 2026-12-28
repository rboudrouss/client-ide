#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/vm_sockets.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

static int fail(void) {
  printf("!%d\n", errno);
  return 1;
}

static int unix_address(struct sockaddr_un *address, const char *path) {
  *address = (struct sockaddr_un){ .sun_family = AF_UNIX };
  if (strlen(path) >= sizeof address->sun_path) return errno = ENAMETOOLONG, -1;
  strcpy(address->sun_path, path);
  return 0;
}

static int listen_unix(const char *path) {
  struct sockaddr_un address;
  int server = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (unix_address(&address, path) || bind(server, (struct sockaddr *)&address, sizeof address) || listen(server, 128)) return -1;
  printf("0\n");
  return server;
}

static int listen_tcp(const char *host, int port) {
  struct sockaddr_in address = { .sin_family = AF_INET, .sin_port = htons(port) };
  socklen_t size = sizeof address;
  int server = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0), on = 1;
  if (inet_pton(AF_INET, host, &address.sin_addr) != 1) return errno = EADDRNOTAVAIL, -1;
  setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
  if (bind(server, (struct sockaddr *)&address, size) || listen(server, 128) || getsockname(server, (struct sockaddr *)&address, &size)) return -1;
  printf("%d\n", ntohs(address.sin_port));
  return server;
}

static int copy(int from, int to) {
  char data[1 << 16];
  ssize_t count = read(from, data, sizeof data);
  for (ssize_t sent = 0; sent < count;) {
    ssize_t written = write(to, data + sent, count - sent);
    if (written <= 0) return 0;
    sent += written;
  }
  return count > 0;
}

static void relay(int first_in, int first_out, int second) {
  struct pollfd sources[] = { { .fd = first_in, .events = POLLIN }, { .fd = second, .events = POLLIN } };
  while (sources[0].fd >= 0 || sources[1].fd >= 0) {
    if (poll(sources, 2, -1) < 0) continue;
    if (sources[0].fd >= 0 && sources[0].revents && !copy(first_in, second)) {
      shutdown(second, SHUT_WR);
      sources[0].fd = -1;
    }
    if (sources[1].fd >= 0 && sources[1].revents && !copy(second, first_out)) {
      if (shutdown(first_out, SHUT_WR)) close(first_out);
      sources[1].fd = -1;
    }
  }
}

static int connect_host(int port) {
  struct sockaddr_vm address = { .svm_family = AF_VSOCK, .svm_cid = VMADDR_CID_HOST, .svm_port = port };
  int host = socket(AF_VSOCK, SOCK_STREAM | SOCK_CLOEXEC, 0);
  return connect(host, (struct sockaddr *)&address, sizeof address) ? -1 : host;
}

static void serve(int server, int port) {
  struct pollfd sources[] = { { .fd = server, .events = POLLIN }, { .fd = 0, .events = POLLIN } };
  for (;;) {
    if (poll(sources, 2, -1) < 0) continue;
    if (sources[1].revents) return;
    int client = accept4(server, NULL, NULL, SOCK_CLOEXEC);
    if (client < 0) continue;
    if (!fork()) {
      int host = connect_host(port);
      if (host >= 0) relay(client, client, host);
      _exit(0);
    }
    close(client);
  }
}

static int run_with_descriptors(char *ports, char **command) {
  int descriptor = 3;
  for (char *port = strtok(ports, ","); port; port = strtok(NULL, ","), descriptor++) {
    int host = connect_host(atoi(port));
    if (host == descriptor) fcntl(descriptor, F_SETFD, 0);
    else if (host >= 0) {
      dup2(host, descriptor);
      close(host);
    }
  }
  execvp(command[0], command);
  perror(command[0]);
  return 127;
}

int main(int count, char **arguments) {
  if (count >= 4 && !strcmp(arguments[1], "run")) return run_with_descriptors(arguments[2], arguments + 3);
  signal(SIGPIPE, SIG_IGN);
  signal(SIGCHLD, SIG_IGN);
  setvbuf(stdout, NULL, _IOLBF, 0);
  if (count == 3 && !strcmp(arguments[1], "connect")) {
    struct sockaddr_un address;
    int server = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (unix_address(&address, arguments[2]) || connect(server, (struct sockaddr *)&address, sizeof address)) return fail();
    printf("0\n");
    relay(0, 1, server);
    return 0;
  }
  if (count < 4) return errno = EINVAL, fail();
  const char *path = count == 4 ? arguments[2] : NULL;
  int server = path ? listen_unix(path) : listen_tcp(arguments[2], atoi(arguments[3]));
  if (server < 0) return fail();
  serve(server, atoi(arguments[count - 1]));
  if (path) unlink(path);
  return 0;
}
