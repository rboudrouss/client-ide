#include <Python.h>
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
  struct library *_Atomic next;
};

__attribute__((import_module("client-ide"), import_name("link")))
enum link_status link_module(const void *bytes, size_t size, struct library *library, library_function *function, char *message, size_t room);

__attribute__((import_module("client-ide"), import_name("count_parameters")))
int count_parameters(PyCFunctionWithKeywords function);

static struct library *_Atomic first;
static _Thread_local struct library *last_linked;

static struct library *_Atomic *next_library(void) {
  return last_linked ? &last_linked->next : &first;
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
  if (!bytes) return false;
  char message[PATH_MAX];
  enum link_status status;
  while ((status = link_module(bytes, size, library, function, message, sizeof message)) == LACKS_LIBRARY) {
    char path[PATH_MAX];
    snprintf(path, sizeof path, SHARED_LIBRARIES "%s", message);
    if (!link_library(message, path, NULL)) break;
  }
  free(bytes);
  if (status == FAILED && getenv("CLIENT_IDE_DEBUG")) fprintf(stderr, "%s: %s\n", library->path, message);
  if (status != LINKED) return false;
  atomic_store(next_library(), library);
  last_linked = library;
  return true;
}

void link_missing_libraries(void) {
  for (struct library *library; (library = atomic_load(next_library())); last_linked = library) {
    size_t size;
    library_function function;
    char message[PATH_MAX];
    void *bytes = read_file(library->path, &size);
    if (!bytes || link_module(bytes, size, library, &function, message, sizeof message) != LINKED) abort();
    free(bytes);
  }
}

uintptr_t _PyWasi_FirstLinkedFunction = UINTPTR_MAX;

PyObject *_PyWasi_TrampolineCall(PyCFunctionWithKeywords function, PyObject *self, PyObject *args, PyObject *keywords) {
  static signed char *counts;
  static size_t known;
  size_t index = (uintptr_t)function - _PyWasi_FirstLinkedFunction;
  if (index >= known) {
    size_t wanted = (index + 1) * 2;
    signed char *larger = realloc(counts, wanted);
    if (!larger) return PyErr_NoMemory();
    memset(larger + known, -1, wanted - known);
    counts = larger;
    known = wanted;
  }
  if (counts[index] < 0) counts[index] = count_parameters(function);
  switch (counts[index]) {
    case 0: return ((PyObject *(*)(void))function)();
    case 1: return ((PyObject *(*)(PyObject *))function)(self);
    case 2: return ((PyObject *(*)(PyObject *, PyObject *))function)(self, args);
    default: return function(self, args, keywords);
  }
}

static void discard(struct library *library) {
  free((char *)library->name);
  free((char *)library->path);
  free((char *)library->symbol);
  free(library);
}

library_function link_library(const char *name, const char *path, const char *symbol) {
  link_missing_libraries();
  struct library *library = calloc(1, sizeof *library);
  if (!library) return NULL;
  library->name = strdup(name);
  library->path = strdup(path);
  library->symbol = symbol ? strdup(symbol) : NULL;
  library_function function;
  if (link_with_needed(library, &function)) {
    if (library->table < _PyWasi_FirstLinkedFunction) _PyWasi_FirstLinkedFunction = library->table;
    return function;
  }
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
