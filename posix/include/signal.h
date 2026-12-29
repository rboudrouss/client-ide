#ifndef CLIENT_IDE_SIGNAL_H
#define CLIENT_IDE_SIGNAL_H

#ifndef _WASI_EMULATED_SIGNAL
#define _WASI_EMULATED_SIGNAL
#endif
#include <__typedef_sigset_t.h>
#include_next <signal.h>
#include <pthread.h>
#include <sys/types.h>

#ifdef __cplusplus
extern "C" {
#endif

#define SIG_BLOCK 0
#define SIG_UNBLOCK 1
#define SIG_SETMASK 2

#define SA_NOCLDSTOP 1
#define SA_NOCLDWAIT 2
#define SA_ONSTACK 0x08000000
#define SA_RESTART 0x10000000
#define SA_NODEFER 0x40000000
#define SA_RESETHAND 0x80000000

struct sigaction {
  void (*sa_handler)(int);
  sigset_t sa_mask;
  int sa_flags;
};

int kill(pid_t pid, int signal);
int killpg(pid_t group, int signal);
int sigaction(int signal, const struct sigaction *action, struct sigaction *previous);
int sigprocmask(int how, const sigset_t *set, sigset_t *previous);
int pthread_sigmask(int how, const sigset_t *set, sigset_t *previous);
int pthread_kill(pthread_t thread, int signal);
int siginterrupt(int signal, int interrupts);
int sigpending(sigset_t *set);
int sigwait(const sigset_t *set, int *signal);
int sigemptyset(sigset_t *set);
int sigfillset(sigset_t *set);
int sigaddset(sigset_t *set, int signal);
int sigdelset(sigset_t *set, int signal);
int sigismember(const sigset_t *set, int signal);

#ifdef __cplusplus
}
#endif

#endif
