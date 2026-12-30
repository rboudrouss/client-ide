#include <stdint.h>
#include "include/stacks.h"

#define STACK_BUDGET (64 << 10)

__attribute__((import_module("client-ide"), import_name("run_on_new_stack"))) void run_on_new_engine_stack(void (*callback)(void *), void *data);
__attribute__((import_module("client-ide"), import_name("switch_stack"))) void switch_engine_stack(struct stack *from, struct stack *to, void (*callback)(void *), void *data);
__attribute__((import_module("client-ide"), import_name("forget_stack"))) void forget_engine_stack(struct stack *stack);

static _Thread_local char *limit;

static char *top(void) { return __builtin_frame_address(0); }

static inline void *stack_pointer(void) {
  void *pointer;
  __asm__(".globaltype __stack_pointer, i32\nglobal.get __stack_pointer\nlocal.set %0" : "=r"(pointer));
  return pointer;
}

static inline void set_stack_pointer(void *pointer) {
  __asm__ volatile(".globaltype __stack_pointer, i32\nlocal.get %0\nglobal.set __stack_pointer" : : "r"(pointer));
}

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

void prepare_stack(struct stack *stack, void *base, size_t size, void (*callback)(void *), void *data) {
  *stack = (struct stack){ .pointer = (void *)(((uintptr_t)base + size) & ~(uintptr_t)15), .callback = callback, .data = data };
}

void switch_stack(struct stack *from, struct stack *to) {
  void (*callback)(void *) = to->callback;
  to->callback = NULL;
  from->pointer = stack_pointer();
  from->limit = limit;
  if (callback) set_stack_pointer(to->pointer);
  limit = to->limit;
  switch_engine_stack(from, to, callback, to->data);
  set_stack_pointer(from->pointer);
}

void forget_stack(struct stack *stack) {
  if (stack->pointer && !stack->callback) forget_engine_stack(stack);
}
