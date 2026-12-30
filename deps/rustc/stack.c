#include <stdbool.h>
#include <stddef.h>

#ifndef STACK_BUDGET
#define STACK_BUDGET (64 << 10)
#endif

__attribute__((import_module("client-ide"), import_name("run_on_new_stack"))) void run_on_new_engine_stack(void (*callback)(void *), void *data);

static _Thread_local char *limit;

static char *top(void) { return __builtin_frame_address(0); }

bool is_stack_sufficient(void) {
  if (!limit) limit = top() - STACK_BUDGET;
  return top() > limit;
}

void run_on_new_stack(void (*callback)(void *), void *data) {
  char *previous = limit;
  limit = top() - STACK_BUDGET;
  run_on_new_engine_stack(callback, data);
  limit = previous;
}

__attribute__((export_name("call_on_this_stack"))) void call_on_this_stack(void (*callback)(void *), void *data) { callback(data); }
