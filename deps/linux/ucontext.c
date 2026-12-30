#include <ucontext.h>

int getcontext(ucontext_t *context) {
  *context = (ucontext_t){ 0 };
  return 0;
}

static void enter(void *context) { ((ucontext_t *)context)->entry(); }

void makecontext(ucontext_t *context, void (*entry)(void), int count, ...) {
  context->entry = entry;
  prepare_stack(&context->stack, context->uc_stack.ss_sp, context->uc_stack.ss_size, enter, context);
}

int swapcontext(ucontext_t *from, ucontext_t *to) {
  switch_stack(&from->stack, &to->stack);
  return 0;
}

void releasecontext(ucontext_t *context) { forget_stack(&context->stack); }
