#include "wasi.h"

#include <errno.h>
#include <fcntl.h>
#include <setjmp.h>
#include <stdarg.h>
#include <string.h>
#include <sys/random.h>
#include <sys/stat.h>

#undef pthread_create

static int create_temporary(char *template, int (*create)(const char *path)) {
  static const char letters[] = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  size_t length = strlen(template);
  if (length < 6 || strcmp(template + length - 6, "XXXXXX")) {
    errno = EINVAL;
    return -1;
  }
  for (int attempt = 0; attempt < 100; attempt++) {
    unsigned char random[6];
    if (getentropy(random, sizeof random)) return -1;
    for (int i = 0; i < 6; i++) template[length - 6 + i] = letters[random[i] % (sizeof letters - 1)];
    int result = create(template);
    if (result >= 0 || errno != EEXIST) return result;
  }
  return -1;
}

static int create_file(const char *path) {
  return open(path, O_RDWR | O_CREAT | O_EXCL, 0600);
}

static int create_directory(const char *path) {
  return mkdir(path, 0700);
}

int mkstemp(char *template) {
  return create_temporary(template, create_file);
}

char *mkdtemp(char *template) {
  return create_temporary(template, create_directory) < 0 ? NULL : template;
}

#define COLLECT_ARGUMENTS(argv, first)                      \
  char *argv[16] = {(char *)first};                         \
  va_list arguments;                                        \
  va_start(arguments, first);                               \
  for (int i = 1; i < 15 && argv[i - 1]; i++) argv[i] = va_arg(arguments, char *); \
  va_end(arguments)

int execl(const char *path, const char *arg, ...) {
  COLLECT_ARGUMENTS(argv, arg);
  return execv(path, argv);
}

int execlp(const char *file, const char *arg, ...) {
  COLLECT_ARGUMENTS(argv, arg);
  return execvp(file, argv);
}

struct thread {
  void *(*start)(void *);
  void *argument;
};

static _Thread_local jmp_buf thread_end;
static _Thread_local void *thread_result;

static void *run_thread(void *data) {
  struct thread thread = *(struct thread *)data;
  free(data);
  if (setjmp(thread_end)) return thread_result;
  return thread.start(thread.argument);
}

int create_thread(pthread_t *thread, const pthread_attr_t *attributes, void *(*start)(void *), void *argument) {
  struct thread *data = malloc(sizeof *data);
  if (!data) return EAGAIN;
  *data = (struct thread){start, argument};
  int error = pthread_create(thread, attributes, run_thread, data);
  if (error) free(data);
  return error;
}

_Noreturn void exit_thread(void *result) {
  thread_result = result;
  longjmp(thread_end, 1);
}
