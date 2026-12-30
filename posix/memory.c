#include <errno.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <unistd.h>

#ifdef _REENTRANT
enum { PAGE = 1 << 16, LEAST_AHEAD = 1 << 20, MOST_AHEAD = 1 << 24 };
static uint64_t next, end;

static int grow(uint64_t size) {
  size_t pages = __builtin_wasm_memory_grow(0, size / PAGE);
  if (pages == SIZE_MAX) return 0;
  uint64_t start = (uint64_t)pages * PAGE;
  if (start != end) next = start;
  end = start + size;
  return 1;
}

static uint64_t ahead(void) {
  uint64_t size = end / 4 / PAGE * PAGE;
  return size < LEAST_AHEAD ? LEAST_AHEAD : size > MOST_AHEAD ? MOST_AHEAD : size;
}

// V8 tells the other threads late that the memory grew, their memory.copy traps until then: it grows long before it is used.
void *__wrap_sbrk(intptr_t increment) {
  static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
  if (increment < 0 || increment % PAGE) abort();
  pthread_mutex_lock(&lock);
  uint64_t size = increment, start = next;
  if (!size && next == end) start = (uint64_t)__builtin_wasm_memory_size(0) * PAGE;
  while (end - next < size) {
    uint64_t missing = size - (end - next);
    if (grow(missing + ahead()) || grow(missing)) continue;
    pthread_mutex_unlock(&lock);
    errno = ENOMEM;
    return (void *)-1;
  }
  if (size) {
    start = next;
    next += size;
    if (end - next < ahead() / 2) grow(ahead());
  }
  pthread_mutex_unlock(&lock);
  return (void *)(uintptr_t)start;
}
#else
void *__real_sbrk(intptr_t increment);

void *__wrap_sbrk(intptr_t increment) {
  return __real_sbrk(increment);
}
#endif
