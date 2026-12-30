#ifndef CLIENT_IDE_UCONTEXT_H
#define CLIENT_IDE_UCONTEXT_H

#include <pthread.h>
#include <setjmp.h>
#include <stdbool.h>
#include <stddef.h>

typedef struct ucontext {
  struct { void *ss_sp; size_t ss_size; int ss_flags; } uc_stack;
  struct ucontext *uc_link;
  void (*entry)(void);
  pthread_t thread;
  jmp_buf end;
  _Atomic int turn;
  bool started, released;
} ucontext_t;

int getcontext(ucontext_t *context);
void makecontext(ucontext_t *context, void (*entry)(void), int count, ...);
int swapcontext(ucontext_t *from, ucontext_t *to);
void releasecontext(ucontext_t *context);

#endif
