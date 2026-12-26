#include <arpa/inet.h>
#include <ctype.h>
#include <netdb.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>
#include "linux.h"

extern char **environ;

enum {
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
enum { LINUX_SO_RCVTIMEO = 20, LINUX_SO_SNDTIMEO = 21 };
enum { WASI_AF_INET = 1, WASI_AF_INET6 = 2 };
_Static_assert(AF_INET == 2 && AF_INET6 == 10 && AF_UNIX == 1 && SOL_SOCKET == 1, "Linux's constants");

#define ul_length(size) ul_inout(size, sizeof(socklen_t))

struct ul_msghdr {
  ul_address_t name;
  uint32_t namelen;
  ul_address_t iov;
  uint32_t iovlen;
  ul_address_t control;
  uint32_t controllen, flags;
};
UL_IMPORT("sendmsg") int32_t ul_sendmsg(int32_t fd, ul_address_t message, uint32_t flags);
UL_IMPORT("recvmsg") int32_t ul_recvmsg(int32_t fd, ul_address_t message, uint32_t flags);

int socket(int domain, int type, int protocol) {
  return checked(ul_call(SYS_socket, ul_imm(domain), ul_imm(type), ul_imm(protocol)));
}

int socketpair(int domain, int type, int protocol, int fds[2]) {
  return checked(ul_call(SYS_socketpair, ul_imm(domain), ul_imm(type), ul_imm(protocol), ul_out(fds, 2 * sizeof *fds)));
}

int bind(int fd, const struct sockaddr *address, socklen_t size) {
  return checked(ul_call(SYS_bind, ul_imm(fd), ul_in(address, size), ul_imm(size)));
}

int listen(int fd, int backlog) {
  return checked(ul_call(SYS_listen, ul_imm(fd), ul_imm(backlog)));
}

int connect(int fd, const struct sockaddr *address, socklen_t size) {
  return checked(ul_call(SYS_connect, ul_imm(fd), ul_in(address, size), ul_imm(size)));
}

int __wrap_accept4(int fd, struct sockaddr *restrict address, socklen_t *restrict size, int flags) {
  if (!address) return checked(ul_call(SYS_accept4, ul_imm(fd), ul_imm(0), ul_imm(0), ul_imm(flags)));
  return checked(ul_call(SYS_accept4, ul_imm(fd), ul_out(address, *size), ul_length(size), ul_imm(flags)));
}

int __wrap_accept(int fd, struct sockaddr *restrict address, socklen_t *restrict size) {
  return __wrap_accept4(fd, address, size, 0);
}

int getsockname(int fd, struct sockaddr *restrict address, socklen_t *restrict size) {
  return checked(ul_call(SYS_getsockname, ul_imm(fd), ul_out(address, *size), ul_length(size)));
}

int getpeername(int fd, struct sockaddr *restrict address, socklen_t *restrict size) {
  return checked(ul_call(SYS_getpeername, ul_imm(fd), ul_out(address, *size), ul_length(size)));
}

ssize_t sendto(int fd, const void *data, size_t length, int flags, const struct sockaddr *address, socklen_t size) {
  enum { MAX_LENGTH = 512 * 1024 };
  if (length > MAX_LENGTH) length = MAX_LENGTH;
  return checked(ul_call(SYS_sendto, ul_imm(fd), ul_in(data, length), ul_imm(length), ul_imm(flags),
                         ul_optional(ul_in, address, size), ul_imm(size)));
}

ssize_t __wrap_send(int fd, const void *data, size_t length, int flags) {
  return sendto(fd, data, length, flags, NULL, 0);
}

ssize_t recvfrom(int fd, void *restrict data, size_t length, int flags, struct sockaddr *restrict address, socklen_t *restrict size) {
  enum { MAX_LENGTH = 512 * 1024 };
  if (length > MAX_LENGTH) length = MAX_LENGTH;
  if (!address) return checked(ul_call(SYS_recvfrom, ul_imm(fd), ul_out(data, length), ul_imm(length), ul_imm(flags), ul_imm(0), ul_imm(0)));
  return checked(ul_call(SYS_recvfrom, ul_imm(fd), ul_out(data, length), ul_imm(length), ul_imm(flags), ul_out(address, *size), ul_length(size)));
}

ssize_t __wrap_recv(int fd, void *data, size_t length, int flags) {
  return recvfrom(fd, data, length, flags, NULL, NULL);
}

ssize_t sendmsg(int fd, const struct msghdr *message, int flags) {
  if (message->msg_controllen) {
    errno = ENOTSUP;
    return -1;
  }
  struct ul_msghdr converted = {
    .name = ul_address(message->msg_name), .namelen = message->msg_namelen,
    .iov = ul_address(message->msg_iov), .iovlen = message->msg_iovlen,
  };
  return checked(ul_sendmsg(fd, ul_address(&converted), flags));
}

ssize_t recvmsg(int fd, struct msghdr *message, int flags) {
  struct ul_msghdr converted = {
    .name = ul_address(message->msg_name), .namelen = message->msg_namelen,
    .iov = ul_address(message->msg_iov), .iovlen = message->msg_iovlen,
  };
  ssize_t length = checked(ul_recvmsg(fd, ul_address(&converted), flags));
  if (length < 0) return -1;
  message->msg_namelen = converted.namelen;
  message->msg_controllen = 0;
  message->msg_flags = converted.flags;
  return length;
}

static int linux_timeout(int level, int option) {
  if (level != SOL_SOCKET) return 0;
  return option == SO_RCVTIMEO ? LINUX_SO_RCVTIMEO : option == SO_SNDTIMEO ? LINUX_SO_SNDTIMEO : 0;
}

int setsockopt(int fd, int level, int option, const void *value, socklen_t size) {
  int timeout = linux_timeout(level, option);
  if (timeout) {
    const struct timeval *time = value;
    int64_t converted[2] = { time->tv_sec, time->tv_usec };
    return checked(ul_call(SYS_setsockopt, ul_imm(fd), ul_imm(level), ul_imm(timeout), ul_in(converted, sizeof converted), ul_imm(sizeof converted)));
  }
  return checked(ul_call(SYS_setsockopt, ul_imm(fd), ul_imm(level), ul_imm(option), ul_in(value, size), ul_imm(size)));
}

int __wrap_getsockopt(int fd, int level, int option, void *restrict value, socklen_t *restrict size) {
  int timeout = linux_timeout(level, option);
  if (timeout) {
    int64_t converted[2];
    socklen_t length = sizeof converted;
    if (checked(ul_call(SYS_getsockopt, ul_imm(fd), ul_imm(level), ul_imm(timeout), ul_out(converted, sizeof converted), ul_length(&length))) < 0) return -1;
    *(struct timeval *)value = (struct timeval){ converted[0], converted[1] };
    *size = sizeof(struct timeval);
    return 0;
  }
  int result = checked(ul_call(SYS_getsockopt, ul_imm(fd), ul_imm(level), ul_imm(option), ul_out(value, *size), ul_length(size)));
  if (!result && level == SOL_SOCKET && option == SO_ERROR && *(int *)value) *(int *)value = error_number(-*(int *)value);
  return result;
}

int __wrap_shutdown(int fd, int how) {
  return checked(ul_call(SYS_shutdown, ul_imm(fd), ul_imm(how)));
}

static int wasi_family(int family) {
  return family == AF_INET ? WASI_AF_INET : family == AF_INET6 ? WASI_AF_INET6 : -1;
}

int __real_inet_pton(int family, const char *restrict text, void *restrict address);
int __wrap_inet_pton(int family, const char *restrict text, void *restrict address) {
  return __real_inet_pton(wasi_family(family), text, address);
}

const char *__real_inet_ntop(int family, const void *restrict address, char *restrict text, socklen_t size);
const char *__wrap_inet_ntop(int family, const void *restrict address, char *restrict text, socklen_t size) {
  return __real_inet_ntop(wasi_family(family), address, text, size);
}

int h_errno;

struct service {
  char name[64], protocol[8];
  int port;
};

static int find_service(struct service *service, const char *name, int port, const char *protocol) {
  char line[256];
  int found = 0;
  FILE *file = fopen("/etc/services", "re");
  while (file && !found && fgets(line, sizeof line, file))
    found = sscanf(line, "%63s %d/%7s", service->name, &service->port, service->protocol) == 3
      && (!protocol || !strcmp(protocol, service->protocol))
      && (name ? !strcmp(name, service->name) : port == service->port);
  if (file) fclose(file);
  return found;
}

static struct servent *service_entry(const char *name, int port, const char *protocol) {
  static struct service service;
  static char *no_aliases[] = { NULL };
  static struct servent entry;
  if (!find_service(&service, name, port, protocol)) return NULL;
  entry = (struct servent){ service.name, no_aliases, htons(service.port), service.protocol };
  return &entry;
}

struct servent *getservbyname(const char *name, const char *protocol) {
  return service_entry(name, 0, protocol);
}

struct servent *getservbyport(int port, const char *protocol) {
  return service_entry(NULL, ntohs(port), protocol);
}

struct protoent *getprotobyname(const char *name) {
  static char *no_aliases[] = { NULL };
  static struct protoent protocols[] = {
    { "ip", no_aliases, IPPROTO_IP }, { "icmp", no_aliases, IPPROTO_ICMP }, { "tcp", no_aliases, IPPROTO_TCP }, { "udp", no_aliases, IPPROTO_UDP },
  };
  for (size_t i = 0; i < sizeof protocols / sizeof *protocols; i++)
    if (!strcmp(protocols[i].p_name, name)) return &protocols[i];
  return NULL;
}

union address {
  struct sockaddr any;
  struct sockaddr_in v4;
  struct sockaddr_in6 v6;
};

static int parse_address(const char *text, int family, union address *address) {
  *address = (union address){ 0 };
  if (family != AF_INET6 && __wrap_inet_pton(AF_INET, text, &address->v4.sin_addr) == 1) return address->any.sa_family = AF_INET;
  if (family != AF_INET && __wrap_inet_pton(AF_INET6, text, &address->v6.sin6_addr) == 1) return address->any.sa_family = AF_INET6;
  return 0;
}

static int append_addresses(struct addrinfo ***end, const union address *address, int port, const struct addrinfo *hints) {
  static const struct { int type, protocol; } kinds[] = { { SOCK_STREAM, IPPROTO_TCP }, { SOCK_DGRAM, IPPROTO_UDP } };
  for (int i = 0; i < 2; i++) {
    if (hints->ai_socktype && hints->ai_socktype != kinds[i].type) continue;
    if (hints->ai_protocol && hints->ai_protocol != kinds[i].protocol) continue;
    struct { struct addrinfo info; union address address; } *entry = calloc(1, sizeof *entry);
    if (!entry) return EAI_MEMORY;
    entry->address = *address;
    int v4 = address->any.sa_family == AF_INET;
    if (v4) entry->address.v4.sin_port = htons(port);
    else entry->address.v6.sin6_port = htons(port);
    entry->info = (struct addrinfo){
      .ai_family = address->any.sa_family, .ai_socktype = kinds[i].type, .ai_protocol = kinds[i].protocol,
      .ai_addrlen = v4 ? sizeof(struct sockaddr_in) : sizeof(struct sockaddr_in6), .ai_addr = &entry->address.any,
    };
    **end = &entry->info;
    *end = &entry->info.ai_next;
  }
  return 0;
}

static int resolve(const char *host, int port, const struct addrinfo *hints, struct addrinfo ***end) {
  int fds[2], status, error = 0;
  pid_t pid;
  if (pipe(fds)) return EAI_SYSTEM;
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, fds[1], STDOUT_FILENO);
  const char *database = hints->ai_family == AF_INET ? "ahostsv4" : hints->ai_family == AF_INET6 ? "ahostsv6" : "ahosts";
  int failed = posix_spawn(&pid, "/usr/bin/getent", &actions, NULL, (char *[]){ "getent", (char *)database, (char *)host, NULL }, environ);
  posix_spawn_file_actions_destroy(&actions);
  close(fds[1]);
  FILE *output = fdopen(fds[0], "r");
  char line[512], text[INET6_ADDRSTRLEN], previous[INET6_ADDRSTRLEN] = "";
  union address address;
  while (!failed && !error && fgets(line, sizeof line, output)) {
    if (sscanf(line, "%45s", text) != 1 || !strcmp(text, previous)) continue;
    strcpy(previous, text);
    if (parse_address(text, hints->ai_family, &address)) error = append_addresses(end, &address, port, hints);
  }
  fclose(output);
  if (!failed) waitpid(pid, &status, 0);
  return error;
}

int getaddrinfo(const char *host, const char *service, const struct addrinfo *hints, struct addrinfo **result) {
  static const struct addrinfo none;
  if (!hints) hints = &none;
  int family = hints->ai_family, port = 0, error = 0;
  if (family != AF_UNSPEC && family != AF_INET && family != AF_INET6) return EAI_FAMILY;
  if (!host && !service) return EAI_NONAME;
  if (service && *service) {
    char *end;
    struct service found;
    port = strtol(service, &end, 10);
    if (*end) {
      if (hints->ai_flags & AI_NUMERICSERV || !find_service(&found, service, 0, hints->ai_socktype == SOCK_DGRAM ? "udp" : "tcp")) return EAI_SERVICE;
      port = found.port;
    }
  }
  struct addrinfo *first = NULL, **end = &first;
  union address address;
  if (!host || !strcmp(host, "localhost")) {
    int any = !host && hints->ai_flags & AI_PASSIVE;
    parse_address(family == AF_INET6 ? (any ? "::" : "::1") : (any ? "0.0.0.0" : "127.0.0.1"), family, &address);
    error = append_addresses(&end, &address, port, hints);
  } else if (parse_address(host, family, &address)) {
    error = append_addresses(&end, &address, port, hints);
  } else if (!(hints->ai_flags & AI_NUMERICHOST)) {
    error = resolve(host, port, hints, &end);
  }
  if (!error && !first) error = EAI_NONAME;
  if (error) {
    freeaddrinfo(first);
    return error;
  }
  if (hints->ai_flags & AI_CANONNAME && host) first->ai_canonname = strdup(host);
  *result = first;
  return 0;
}

void freeaddrinfo(struct addrinfo *addresses) {
  while (addresses) {
    struct addrinfo *next = addresses->ai_next;
    free(addresses->ai_canonname);
    free(addresses);
    addresses = next;
  }
}

int getnameinfo(const struct sockaddr *address, socklen_t size, char *host, socklen_t host_size,
                char *service, socklen_t service_size, int flags) {
  const union address *from = (const union address *)address;
  int v4 = address->sa_family == AF_INET;
  if (!v4 && address->sa_family != AF_INET6) return EAI_FAMILY;
  if (host && host_size) {
    if (flags & NI_NAMEREQD) return EAI_NONAME;
    const void *number = v4 ? (const void *)&from->v4.sin_addr : &from->v6.sin6_addr;
    if (!__wrap_inet_ntop(address->sa_family, number, host, host_size)) return EAI_OVERFLOW;
  }
  if (service && service_size) {
    int port = ntohs(v4 ? from->v4.sin_port : from->v6.sin6_port);
    struct service found;
    int named = !(flags & NI_NUMERICSERV) && find_service(&found, NULL, port, flags & NI_DGRAM ? "udp" : "tcp");
    int length = named ? snprintf(service, service_size, "%s", found.name) : snprintf(service, service_size, "%d", port);
    if ((socklen_t)length >= service_size) return EAI_OVERFLOW;
  }
  return 0;
}

const char *gai_strerror(int error) {
  switch (error) {
    case 0: return "No error";
    case EAI_BADFLAGS: return "Invalid flags";
    case EAI_NONAME: return "Name does not resolve";
    case EAI_AGAIN: return "Try again";
    case EAI_FAIL: return "Non-recoverable error";
    case EAI_FAMILY: return "Unrecognized address family or invalid length";
    case EAI_SOCKTYPE: return "Unrecognized socket type";
    case EAI_SERVICE: return "Unrecognized service";
    case EAI_MEMORY: return "Out of memory";
    case EAI_SYSTEM: return "System error";
    case EAI_OVERFLOW: return "Overflow";
    default: return "Unknown error";
  }
}

const char *hstrerror(int error) {
  return error == TRY_AGAIN ? "Try again" : error == NO_RECOVERY ? "Non-recoverable error" : "Host not found";
}

struct hostent *gethostbyname(const char *name) {
  static struct hostent host;
  static struct in_addr address;
  static char *addresses[] = { (char *)&address, NULL }, *no_aliases[] = { NULL };
  static char canonical[256];
  struct addrinfo *found;
  if (getaddrinfo(name, NULL, &(struct addrinfo){ .ai_family = AF_INET, .ai_socktype = SOCK_STREAM }, &found)) {
    h_errno = HOST_NOT_FOUND;
    return NULL;
  }
  address = ((struct sockaddr_in *)found->ai_addr)->sin_addr;
  freeaddrinfo(found);
  snprintf(canonical, sizeof canonical, "%s", name);
  host = (struct hostent){ canonical, no_aliases, AF_INET, sizeof address, addresses };
  return &host;
}

struct hostent *gethostbyaddr(const void *address, socklen_t size, int family) {
  char text[INET6_ADDRSTRLEN];
  static struct hostent host;
  static char name[] = "localhost", *no_aliases[] = { NULL }, *addresses[2];
  static struct in_addr loopback;
  if (family != AF_INET || !__wrap_inet_ntop(family, address, text, sizeof text) || strncmp(text, "127.", 4)) {
    h_errno = HOST_NOT_FOUND;
    return NULL;
  }
  loopback = *(const struct in_addr *)address;
  addresses[0] = (char *)&loopback;
  host = (struct hostent){ name, no_aliases, AF_INET, sizeof loopback, addresses };
  return &host;
}
