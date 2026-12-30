#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/inotify.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/sysmacros.h>
#include <unistd.h>

enum operation {
  STAT = 1, LSTAT, READDIR, READ, WRITE, MKDIR, UNLINK, RMDIR, RENAME, READLINK, SYMLINK, CHMOD, REALPATH, ACCESS, UTIMES, TRUNCATE, WATCH, UNWATCH, WATCHED_ON, YIELD_TO_OTHERS
};
enum { NICENESS = 10 };
enum { CREATE = 1, EXCLUSIVE = 2, TRUNCATE_FIRST = 4, APPEND = 8 };
#define EVENT_ID 0xffffffffu
#define WATCHED (IN_CREATE | IN_DELETE | IN_CLOSE_WRITE | IN_MOVED_FROM | IN_MOVED_TO | IN_DELETE_SELF | IN_MOVE_SELF)

struct buffer {
  uint8_t *data;
  size_t size, capacity;
};

static struct buffer reply;

static void *append(const void *data, size_t size) {
  if (reply.size + size > reply.capacity) {
    reply.capacity = (reply.size + size) * 2;
    if (!(reply.data = realloc(reply.data, reply.capacity))) abort();
  }
  void *start = reply.data + reply.size;
  if (data) memcpy(start, data, size);
  reply.size += size;
  return start;
}

static void append32(uint32_t value) { append(&value, sizeof value); }
static void append64(uint64_t value) { append(&value, sizeof value); }

static void append_string(const char *text) {
  append32(strlen(text));
  append(text, strlen(text));
}

static int transfer(int fd, uint8_t *data, size_t size, int writing) {
  while (size) {
    ssize_t count = writing ? write(fd, data, size) : read(fd, data, size);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return -1;
    data += count;
    size -= count;
  }
  return 0;
}

static void send_reply(uint32_t id, int32_t error, size_t payload) {
  uint32_t header[3] = { sizeof header - sizeof header[0] + payload, id, error };
  if (transfer(1, (uint8_t *)header, sizeof header, 1) || transfer(1, reply.data, payload, 1)) exit(0);
}

struct request {
  uint8_t *next, *end;
};

static uint64_t take(struct request *request, size_t size) {
  uint64_t value = 0;
  if (request->next + size > request->end) exit(1);
  memcpy(&value, request->next, size);
  request->next += size;
  return value;
}

static char *take_string(struct request *request) {
  size_t size = take(request, 4);
  if (request->next + size > request->end) exit(1);
  char *text = strndup((char *)request->next, size);
  request->next += size;
  return text;
}

static uint64_t milliseconds(struct timespec time) { return time.tv_sec * 1000ull + time.tv_nsec / 1000000; }

static int describe(const char *path, int follow) {
  struct stat status;
  if (fstatat(AT_FDCWD, path, &status, follow ? 0 : AT_SYMLINK_NOFOLLOW)) return errno;
  append32(status.st_mode);
  append32(status.st_uid);
  append32(status.st_gid);
  append32(status.st_nlink);
  append64(status.st_ino);
  append64(status.st_size);
  append64(milliseconds(status.st_atim));
  append64(milliseconds(status.st_mtim));
  append64(milliseconds(status.st_ctim));
  return 0;
}

static uint8_t type_of(const char *directory, const struct dirent *entry) {
  if (entry->d_type != DT_UNKNOWN) return entry->d_type;
  char path[PATH_MAX];
  struct stat status;
  snprintf(path, sizeof path, "%s/%s", directory, entry->d_name);
  return lstat(path, &status) ? DT_UNKNOWN : IFTODT(status.st_mode);
}

static int list(const char *path) {
  DIR *directory = opendir(path);
  if (!directory) return errno;
  struct dirent *entry;
  while ((entry = readdir(directory))) {
    if (!strcmp(entry->d_name, ".") || !strcmp(entry->d_name, "..")) continue;
    append32(type_of(path, entry));
    append_string(entry->d_name);
  }
  closedir(directory);
  return 0;
}

static int read_file(const char *path, uint64_t offset, uint32_t size) {
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return errno;
  uint8_t *start = append(NULL, size);
  size_t done = 0;
  ssize_t count = 0;
  while (done < size && (count = pread(fd, start + done, size - done, offset + done)) > 0) done += count;
  int error = count < 0 ? errno : 0;
  reply.size -= size - done;
  close(fd);
  return error;
}

static int write_file(const char *path, uint32_t flags, uint32_t mode, uint64_t offset, uint8_t *data, size_t size) {
  int options = O_WRONLY | O_CLOEXEC | (flags & CREATE ? O_CREAT : 0) | (flags & EXCLUSIVE ? O_EXCL : 0) | (flags & TRUNCATE_FIRST ? O_TRUNC : 0) | (flags & APPEND ? O_APPEND : 0);
  int fd = open(path, options, mode);
  if (fd < 0) return errno;
  if (!(flags & APPEND)) lseek(fd, offset, SEEK_SET);
  int error = size && transfer(fd, data, size, 1) ? errno : 0;
  return close(fd) && !error ? errno : error;
}

static int set_times(const char *path, uint64_t accessed, uint64_t modified) {
  struct timespec times[2] = { { accessed / 1000, accessed % 1000 * 1000000 }, { modified / 1000, modified % 1000 * 1000000 } };
  return utimensat(AT_FDCWD, path, times, 0) ? errno : 0;
}

static int watch(int watcher, const char *path) {
  int id = inotify_add_watch(watcher, path, WATCHED);
  if (id < 0) return errno;
  append32(id);
  return 0;
}

static char *follow_link(const char *path, char *target) {
  ssize_t size = readlink(path, target, PATH_MAX - 1);
  if (size < 0) return NULL;
  target[size] = 0;
  return target;
}

static void append_watched(const char *path, dev_t device) {
  FILE *information = fopen(path, "re");
  char line[512];
  unsigned long long inode;
  unsigned on;
  while (information && fgets(line, sizeof line, information))
    if (sscanf(line, "inotify wd:%*x ino:%llx sdev:%x", &inode, &on) == 2 && on == (major(device) << 20 | minor(device))) append64(inode);
  if (information) fclose(information);
}

static int watched_on(const char *path) {
  struct stat status;
  if (stat(path, &status)) return errno;
  append64(status.st_dev);
  DIR *processes = opendir("/proc");
  struct dirent *process, *descriptor;
  while (processes && (process = readdir(processes))) {
    char name[PATH_MAX], target[PATH_MAX];
    if (process->d_name[0] < '0' || process->d_name[0] > '9') continue;
    snprintf(name, sizeof name, "/proc/%s/fd", process->d_name);
    DIR *descriptors = opendir(name);
    while (descriptors && (descriptor = readdir(descriptors))) {
      snprintf(name, sizeof name, "/proc/%s/fd/%s", process->d_name, descriptor->d_name);
      if (!follow_link(name, target) || !strstr(target, "inotify")) continue;
      snprintf(name, sizeof name, "/proc/%s/fdinfo/%s", process->d_name, descriptor->d_name);
      append_watched(name, status.st_dev);
    }
    if (descriptors) closedir(descriptors);
  }
  if (processes) closedir(processes);
  return 0;
}

static int resolve(const char *path, char *(*function)(const char *, char *)) {
  char resolved[PATH_MAX];
  if (!function(path, resolved)) return errno;
  append_string(resolved);
  return 0;
}

static int answer(int watcher, struct request *request) {
  enum operation operation = take(request, 4);
  if (operation == UNWATCH) return inotify_rm_watch(watcher, take(request, 4)) ? errno : 0;
  if (operation == YIELD_TO_OTHERS) return setpriority(PRIO_PROCESS, take(request, 4), NICENESS) ? errno : 0;
  char *path = take_string(request), *other = NULL;
  int error = 0;
  uint64_t first, second;
  switch (operation) {
    case STAT: error = describe(path, 1); break;
    case LSTAT: error = describe(path, 0); break;
    case READDIR: error = list(path); break;
    case READ:
      first = take(request, 8);
      error = read_file(path, first, take(request, 4));
      break;
    case WRITE: {
      uint32_t flags = take(request, 4), mode = take(request, 4);
      first = take(request, 8);
      error = write_file(path, flags, mode, first, request->next, request->end - request->next);
      break;
    }
    case MKDIR: error = mkdir(path, take(request, 4)) ? errno : 0; break;
    case UNLINK: error = unlink(path) ? errno : 0; break;
    case RMDIR: error = rmdir(path) ? errno : 0; break;
    case RENAME: error = rename(path, other = take_string(request)) ? errno : 0; break;
    case READLINK: error = resolve(path, follow_link); break;
    case SYMLINK: error = symlink(other = take_string(request), path) ? errno : 0; break;
    case CHMOD: error = chmod(path, take(request, 4)) ? errno : 0; break;
    case REALPATH: error = resolve(path, realpath); break;
    case ACCESS: error = access(path, take(request, 4)) ? errno : 0; break;
    case UTIMES:
      first = take(request, 8);
      second = take(request, 8);
      error = set_times(path, first, second);
      break;
    case TRUNCATE: error = truncate(path, take(request, 8)) ? errno : 0; break;
    case WATCH: error = watch(watcher, path); break;
    case WATCHED_ON: error = watched_on(path); break;
    default: error = ENOSYS;
  }
  free(path);
  free(other);
  return error;
}

static void serve_request(int watcher) {
  uint32_t header[2];
  if (transfer(0, (uint8_t *)header, sizeof header, 0)) exit(0);
  size_t size = header[0] - sizeof header[1];
  uint8_t *body = malloc(size);
  if (!body || transfer(0, body, size, 0)) exit(0);
  struct request request = { body, body + size };
  reply.size = 0;
  int error = answer(watcher, &request);
  send_reply(header[1], error, error ? 0 : reply.size);
  free(body);
}

static void send_events(int watcher) {
  _Alignas(struct inotify_event) uint8_t events[65536];
  ssize_t size = read(watcher, events, sizeof events);
  reply.size = 0;
  for (ssize_t offset = 0; offset < size;) {
    struct inotify_event *event = (struct inotify_event *)(events + offset);
    append32(event->wd);
    append32(event->mask);
    append_string(event->len ? event->name : "");
    offset += sizeof *event + event->len;
  }
  send_reply(EVENT_ID, 0, reply.size);
}

int main(void) {
  int watcher = inotify_init1(IN_CLOEXEC);
  struct pollfd sources[] = { { .fd = 0, .events = POLLIN }, { .fd = watcher, .events = POLLIN } };
  umask(022);
  append(NULL, 1 << 16);
  for (;;) {
    if (poll(sources, 2, -1) < 0) continue;
    if (sources[1].revents) send_events(watcher);
    if (sources[0].revents) serve_request(watcher);
  }
}
