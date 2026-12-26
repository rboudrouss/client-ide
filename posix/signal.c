#include <pthread.h>
#include <signal.h>
#include <string.h>
#include <unistd.h>
#include <wasi/api.h>
#include "linux.h"

enum { SIGNALS = 65, UL_SIG_DFL = 0, UL_SIG_IGN = 1, UL_SIG_CATCH = 2, RETRY_MICROSECONDS = 20000 };

UL_IMPORT("sigaction") int32_t ul_sigaction(uint32_t signal, uint32_t how);
UL_IMPORT("sigtake") uint64_t ul_sigtake(uint64_t mask);
UL_IMPORT("sigfd") int32_t ul_sigfd(void);

static struct sigaction actions[SIGNALS];
static _Atomic sigset_t blocked;

static sigset_t bit(int signal) {
  return 1ull << (signal - 1);
}

static int valid(int signal) {
  if (signal > 0 && signal < SIGNALS) return 1;
  errno = EINVAL;
  return 0;
}

static int has_handler(int signal) {
  return actions[signal].sa_handler != SIG_DFL && actions[signal].sa_handler != SIG_IGN;
}

static void run_handler(int signal) {
  struct sigaction action = actions[signal];
  if (!has_handler(signal)) return;
  if (action.sa_flags & SA_RESETHAND) sigaction(signal, &(struct sigaction){ .sa_handler = SIG_DFL }, NULL);
  action.sa_handler(signal);
}

static sigset_t run_pending_handlers(void) {
  int error = errno;
  sigset_t taken = ul_sigtake(~blocked);
  for (int signal = 1; signal < SIGNALS; signal++)
    if (taken & bit(signal)) run_handler(signal);
  errno = error;
  return taken;
}

#ifdef _REENTRANT
static pthread_mutex_t running;

void run_signal_handlers(void) {
  pthread_mutex_lock(&running);
  run_pending_handlers();
  pthread_mutex_unlock(&running);
}

static void *watch_signals(void *argument) {
  int fd = ul_sigfd();
  if (fd < 0) return NULL;
  for (;;) {
    struct { int32_t fd; int16_t events, revents; } ready = { fd, 1, 0 };
    if (ul_call(SYS_ppoll, ul_inout(&ready, sizeof ready), ul_imm(1), ul_imm(0), ul_imm(0), ul_imm(0)) <= 0) continue;
    pthread_mutex_lock(&running);
    sigset_t taken = run_pending_handlers();
    pthread_mutex_unlock(&running);
    if (!taken) usleep(RETRY_MICROSECONDS);
  }
}

static void start_watching(void) {
  pthread_t thread;
  pthread_mutexattr_t recursive;
  pthread_mutexattr_init(&recursive);
  pthread_mutexattr_settype(&recursive, PTHREAD_MUTEX_RECURSIVE);
  pthread_mutex_init(&running, &recursive);
  if (!pthread_create(&thread, NULL, watch_signals, NULL)) pthread_detach(thread);
}

static void watch(void) {
  static pthread_once_t once = PTHREAD_ONCE_INIT;
  pthread_once(&once, start_watching);
}
#else
void run_signal_handlers(void) {
  run_pending_handlers();
}

static void watch(void) {}
#endif

int sigaction(int signal, const struct sigaction *action, struct sigaction *previous) {
  if (!valid(signal)) return -1;
  struct sigaction old = actions[signal];
  if (action) {
    if (signal == SIGKILL || signal == SIGSTOP) {
      errno = EINVAL;
      return -1;
    }
    actions[signal] = *action;
    uint32_t how = has_handler(signal) ? UL_SIG_CATCH : action->sa_handler == SIG_IGN ? UL_SIG_IGN : UL_SIG_DFL;
    if (how == UL_SIG_CATCH) watch();
    ul_sigaction(signal, how);
  }
  if (previous) *previous = old;
  return 0;
}

void (*__wrap_signal(int signal, void (*handler)(int)))(int) {
  struct sigaction previous;
  if (sigaction(signal, &(struct sigaction){ .sa_handler = handler, .sa_flags = SA_RESTART }, &previous)) return SIG_ERR;
  return previous.sa_handler;
}

int __wrap_raise(int signal) {
  if (!valid(signal)) return -1;
  if (!has_handler(signal) || blocked & bit(signal)) return kill(getpid(), signal);
  run_handler(signal);
  return 0;
}

int sigprocmask(int how, const sigset_t *set, sigset_t *previous) {
  sigset_t old = blocked;
  if (previous) *previous = old;
  if (!set) return 0;
  switch (how) {
    case SIG_BLOCK: blocked |= *set; break;
    case SIG_UNBLOCK: blocked &= ~*set; break;
    case SIG_SETMASK: blocked = *set; break;
    default: errno = EINVAL; return -1;
  }
  if (old & ~blocked) run_signal_handlers();
  return 0;
}

int pthread_sigmask(int how, const sigset_t *set, sigset_t *previous) {
  return sigprocmask(how, set, previous) ? errno : 0;
}

int sigemptyset(sigset_t *set) {
  *set = 0;
  return 0;
}

int sigfillset(sigset_t *set) {
  *set = ~0ull;
  return 0;
}

int sigaddset(sigset_t *set, int signal) {
  if (!valid(signal)) return -1;
  *set |= bit(signal);
  return 0;
}

int sigdelset(sigset_t *set, int signal) {
  if (!valid(signal)) return -1;
  *set &= ~bit(signal);
  return 0;
}

int sigismember(const sigset_t *set, int signal) {
  return valid(signal) ? !!(*set & bit(signal)) : -1;
}

int kill(pid_t pid, int signal) {
  return checked(ul_call(SYS_kill, ul_imm(pid), ul_imm(signal)));
}

int killpg(pid_t group, int signal) {
  return kill(-group, signal);
}

static __wasi_errno_t interruptible(__wasi_errno_t error) {
  if (error == __WASI_ERRNO_INTR) run_signal_handlers();
  return error;
}

__wasi_errno_t __real___wasi_fd_read(__wasi_fd_t fd, const __wasi_iovec_t *vectors, size_t count, __wasi_size_t *size);
__wasi_errno_t __wrap___wasi_fd_read(__wasi_fd_t fd, const __wasi_iovec_t *vectors, size_t count, __wasi_size_t *size) {
  return interruptible(__real___wasi_fd_read(fd, vectors, count, size));
}

__wasi_errno_t __real___wasi_fd_write(__wasi_fd_t fd, const __wasi_ciovec_t *vectors, size_t count, __wasi_size_t *size);
__wasi_errno_t __wrap___wasi_fd_write(__wasi_fd_t fd, const __wasi_ciovec_t *vectors, size_t count, __wasi_size_t *size) {
  return interruptible(__real___wasi_fd_write(fd, vectors, count, size));
}

__wasi_errno_t __real___wasi_poll_oneoff(const __wasi_subscription_t *in, __wasi_event_t *out, __wasi_size_t count, __wasi_size_t *size);
__wasi_errno_t __wrap___wasi_poll_oneoff(const __wasi_subscription_t *in, __wasi_event_t *out, __wasi_size_t count, __wasi_size_t *size) {
  return interruptible(__real___wasi_poll_oneoff(in, out, count, size));
}
