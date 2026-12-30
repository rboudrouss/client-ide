#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "libraries.h"

enum link_status { LINKED, LACKS_LIBRARY, FAILED };

struct library {
  const char *name, *symbol;
  uint32_t memory, table;
  const char *path;
  struct addition addition;
};

__attribute__((import_module("client-ide"), import_name("link")))
enum link_status link_module(const void *bytes, size_t size, struct library *library, library_function *function, char *message, size_t room);

static struct addition *_Atomic first;
static _Thread_local struct addition *last_repeated;
static pthread_mutex_t additions = PTHREAD_MUTEX_INITIALIZER;
static _Thread_local unsigned times_locked;
static _Thread_local char problem[PATH_MAX];

uintptr_t first_linked_function = UINTPTR_MAX;

const char *link_problem(void) {
  return problem;
}

static struct addition *_Atomic *next_addition(void) {
  return last_repeated ? &last_repeated->next : &first;
}

void lock_additions(void) {
  if (!times_locked++) pthread_mutex_lock(&additions);
  link_missing_libraries();
}

void unlock_additions(void) {
  if (!--times_locked) pthread_mutex_unlock(&additions);
}

void record_addition(struct addition *addition) {
  atomic_store(next_addition(), addition);
  last_repeated = addition;
}

void link_missing_libraries(void) {
  for (struct addition *addition; (addition = atomic_load(next_addition())); last_repeated = addition) addition->repeat(addition);
}

static void *read_file(const char *path, size_t *size) {
  int fd = open(path, O_RDONLY);
  if (fd < 0) return NULL;
  struct stat status;
  char *bytes = fstat(fd, &status) == 0 ? malloc(status.st_size) : NULL;
  *size = 0;
  for (ssize_t count = 1; bytes && count; *size += count) {
    count = read(fd, bytes + *size, status.st_size - *size);
    if (count >= 0) continue;
    free(bytes);
    bytes = NULL;
  }
  close(fd);
  return bytes;
}

static bool link_with_needed(struct library *library, library_function *function) {
  size_t size;
  void *bytes = read_file(library->path, &size);
  if (!bytes) {
    snprintf(problem, sizeof problem, "%s", strerror(errno));
    return false;
  }
  enum link_status status;
  while ((status = link_module(bytes, size, library, function, problem, sizeof problem)) == LACKS_LIBRARY) {
    char name[NAME_MAX], path[PATH_MAX];
    snprintf(name, sizeof name, "%s", problem);
    snprintf(path, sizeof path, SHARED_LIBRARIES "%s", name);
    if (!link_library(name, path, NULL)) break;
  }
  free(bytes);
  if (status == FAILED && getenv("CLIENT_IDE_DEBUG")) fprintf(stderr, "%s: %s\n", library->path, problem);
  if (status != LINKED) return false;
  record_addition(&library->addition);
  return true;
}

static void link_again(struct addition *addition) {
  struct library *library = (struct library *)((char *)addition - offsetof(struct library, addition));
  size_t size;
  library_function function;
  void *bytes = read_file(library->path, &size);
  if (!bytes || link_module(bytes, size, library, &function, problem, sizeof problem) != LINKED) abort();
  free(bytes);
}

static void discard(struct library *library) {
  free((char *)library->name);
  free((char *)library->path);
  free((char *)library->symbol);
  free(library);
}

library_function link_library(const char *name, const char *path, const char *symbol) {
  struct library *library = calloc(1, sizeof *library);
  if (!library) return NULL;
  library->name = strdup(name);
  library->path = strdup(path);
  library->symbol = symbol ? strdup(symbol) : NULL;
  library->addition.repeat = link_again;
  library_function function;
  lock_additions();
  bool linked = link_with_needed(library, &function);
  if (linked && library->table < first_linked_function) first_linked_function = library->table;
  unlock_additions();
  if (linked) return function;
  discard(library);
  return NULL;
}

struct start {
  void *(*routine)(void *);
  void *argument;
};

static void *start_linked(void *argument) {
  struct start start = *(struct start *)argument;
  free(argument);
  link_missing_libraries();
  return start.routine(start.argument);
}

int __real_pthread_create(pthread_t *thread, const pthread_attr_t *attributes, void *(*routine)(void *), void *argument);
int __wrap_pthread_create(pthread_t *thread, const pthread_attr_t *attributes, void *(*routine)(void *), void *argument) {
  struct start *start = malloc(sizeof *start);
  if (!start) return EAGAIN;
  *start = (struct start){ routine, argument };
  int error = __real_pthread_create(thread, attributes, start_linked, start);
  if (error) free(start);
  return error;
}

int pthread_atfork(void (*prepare)(void), void (*parent)(void), void (*child)(void)) {
  return 0;
}
