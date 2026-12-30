#ifndef CLIENT_IDE_STACKS_H
#define CLIENT_IDE_STACKS_H

#include <stdbool.h>
#include <stddef.h>

struct stack {
  void *pointer;
  char *limit;
  void (*callback)(void *);
  void *data;
};

bool is_stack_sufficient(void);
void run_on_new_stack(void (*callback)(void *), void *data);
void prepare_stack(struct stack *stack, void *base, size_t size, void (*callback)(void *), void *data);
void switch_stack(struct stack *from, struct stack *to);
void forget_stack(struct stack *stack);

#endif
