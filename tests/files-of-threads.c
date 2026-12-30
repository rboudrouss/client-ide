#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

enum { THREADS = 8, ROUNDS = 40, NUMBERS = 100000, BLOCK = 4096, MANY = 300 };
static _Atomic int failures;

static void expect(int is_right, const char *what, int thread, int round) {
  if (is_right || failures++ >= 10) return;
  printf("%s: thread %d, round %d, %s\n", what, thread, round, strerror(errno));
}

static void *write_and_read(void *argument) {
  int thread = (int)(long)argument;
  unsigned seed = thread;
  int *numbers = malloc((NUMBERS + 1) * sizeof *numbers);
  for (int round = 0; round < ROUNDS; round++) {
    char path[64], final[64];
    snprintf(path, sizeof path, "thread-%d-%d", thread, round);
    snprintf(final, sizeof final, "%s.o", path);
    int own = thread << 20 | round, count = 1 + rand_r(&seed) % NUMBERS;
    ssize_t size = count * sizeof *numbers, got = 0, part;
    for (int i = 0; i < count; i++) numbers[i] = own;
    int fd = open(path, O_CREAT | O_TRUNC | O_RDWR, 0644);
    expect(fd >= 0, "open", thread, round);
    for (ssize_t at = 0; at < size; at += part) {
      part = size - at < BLOCK ? size - at : BLOCK;
      expect(write(fd, (char *)numbers + at, part) == part, "write", thread, round);
    }
    expect(pwrite(fd, numbers, sizeof own, 0) == sizeof own, "pwrite", thread, round);
    expect(!close(fd), "close", thread, round);
    expect(!rename(path, final), "rename", thread, round);
    fd = open(final, O_RDONLY);
    memset(numbers, 0, size);
    while ((part = read(fd, (char *)numbers + got, size + 1 - got)) > 0) got += part;
    expect(!close(fd), "close after reading", thread, round);
    expect(got == size, "size", thread, round);
    int i = 0;
    while (i < count && numbers[i] == own) i++;
    expect(i == count, "content", thread, round);
    expect(!unlink(final), "unlink", thread, round);
  }
  free(numbers);
  return NULL;
}

static void *append(void *argument) {
  for (int round = 0; round < ROUNDS * 10; round++)
    expect(write(*(int *)argument, "line\n", 5) == 5, "append", 0, round);
  return NULL;
}

static void run(void *(*body)(void *), void *shared) {
  pthread_t threads[THREADS];
  for (long i = 0; i < THREADS; i++) pthread_create(&threads[i], NULL, body, shared ? shared : (void *)(i + 1));
  for (int i = 0; i < THREADS; i++) pthread_join(threads[i], NULL);
}

static void open_many(void) {
  static int others[MANY], files[MANY];
  for (int i = 0; i < MANY; i++) {
    char path[64];
    snprintf(path, sizeof path, "many-%d", i);
    others[i] = open("/etc/passwd", O_RDONLY);
    files[i] = open(path, O_CREAT | O_RDWR, 0644);
    expect(others[i] >= 0 && files[i] >= 0 && write(files[i], &i, sizeof i) == sizeof i, "open many", 0, i);
  }
  for (int i = 0; i < MANY; i++) {
    char path[64], start[4] = "";
    int number = -1;
    snprintf(path, sizeof path, "many-%d", i);
    expect(pread(others[i], start, 4, 0) == 4 && !memcmp(start, "root", 4), "another file", 0, i);
    expect(pread(files[i], &number, sizeof number, 0) == sizeof number && number == i, "one of many", 0, i);
    expect(!close(others[i]) && !close(files[i]) && !unlink(path), "close many", 0, i);
  }
}

int main(void) {
  run(write_and_read, NULL);
  int log = open("log", O_CREAT | O_WRONLY | O_APPEND, 0644);
  run(append, &log);
  struct stat status;
  expect(!fstat(log, &status) && status.st_size == THREADS * ROUNDS * 10 * 5, "log", 0, (int)status.st_size);
  expect(!close(log) && !unlink("log"), "close the log", 0, 0);
  open_many();
  printf("%d failures\n", failures);
}
