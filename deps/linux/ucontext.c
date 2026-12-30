#include <errno.h>
#include <string.h>
#include <ucontext.h>

static void give_turn(ucontext_t *context) {
  context->turn = 1;
  __builtin_wasm_memory_atomic_notify((int *)&context->turn, 1);
}

static void await_turn(ucontext_t *context) {
  while (!context->turn) __builtin_wasm_memory_atomic_wait32((int *)&context->turn, 0, -1);
  context->turn = 0;
}

static void *start(void *started) {
  ucontext_t *context = started;
  if (!setjmp(context->end)) context->entry();
  return NULL;
}

int getcontext(ucontext_t *context) {
  memset(context, 0, sizeof *context);
  return 0;
}

void makecontext(ucontext_t *context, void (*entry)(void), int count, ...) {
  context->entry = entry;
}

int swapcontext(ucontext_t *from, ucontext_t *to) {
  if (to->entry && !to->started) {
    pthread_attr_t attributes;
    pthread_attr_init(&attributes);
    pthread_attr_setstacksize(&attributes, to->uc_stack.ss_size);
    errno = pthread_create(&to->thread, &attributes, start, to);
    pthread_attr_destroy(&attributes);
    if (errno) return -1;
    to->started = true;
  } else {
    give_turn(to);
  }
  await_turn(from);
  if (from->released) longjmp(from->end, 1);
  return 0;
}

void releasecontext(ucontext_t *context) {
  if (!context->started) return;
  context->released = true;
  give_turn(context);
  pthread_join(context->thread, NULL);
}
