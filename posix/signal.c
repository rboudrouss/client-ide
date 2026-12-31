#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <unistd.h>
#include <wasi/api.h>
#include "linux.h"

enum { SIGNALS = 65, UL_SIG_DFL = 0, UL_SIG_IGN = 1, UL_SIG_CATCH = 2, POLL_MICROSECONDS = 20000 };

UL_IMPORT("sigaction") int32_t ul_sigaction(uint32_t signal, uint32_t how);
UL_IMPORT("sigtake") uint64_t ul_sigtake(uint64_t mask);
UL_IMPORT("sigfd") int32_t ul_sigfd(void);
UL_IMPORT("thread_at_signal") int32_t ul_thread_at_signal(void);

static struct sigaction actions[SIGNALS];
static _Atomic sigset_t blocked, pending;
static sigset_t chosen;
static _Atomic unsigned handled;

#ifdef _REENTRANT
static pthread_t main_thread;
static _Thread_local sigset_t blocked_by_thread;

__attribute__((constructor)) static void remember_main_thread(void) {
  main_thread = pthread_self();
}

static int is_main_thread(void) {
  return pthread_equal(pthread_self(), main_thread);
}
#endif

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

static void apply(int signal) {
  int is_blocked = !!(blocked & bit(signal)), is_terminal_access = signal == SIGTTIN || signal == SIGTTOU;
  if (is_blocked && is_terminal_access) ul_sigaction(signal, UL_SIG_IGN);
  else if (is_blocked || has_handler(signal)) ul_sigaction(signal, UL_SIG_CATCH);
  else ul_sigaction(signal, actions[signal].sa_handler == SIG_IGN ? UL_SIG_IGN : UL_SIG_DFL);
}

static sigset_t take(sigset_t set) {
  pending |= ul_sigtake(~0ull);
  return atomic_fetch_and(&pending, ~set) & set;
}

static void run_handler(int signal) {
  struct sigaction action = actions[signal];
  if (action.sa_handler == SIG_IGN) return;
  if (action.sa_handler == SIG_DFL) {
    ul_sigaction(signal, UL_SIG_DFL);
    kill(getpid(), signal);
    return;
  }
  if (action.sa_flags & SA_RESETHAND) sigaction(signal, &(struct sigaction){ .sa_handler = SIG_DFL }, NULL);
  action.sa_handler(signal);
  handled++;
}

static void run_pending_handlers(void) {
  int error = errno;
  sigset_t taken = take(~blocked);
  for (int signal = 1; signal < SIGNALS; signal++)
    if (taken & bit(signal)) run_handler(signal);
  errno = error;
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
    run_signal_handlers();
  }
}

static void start_watching(void) {
  pthread_t thread;
  pthread_mutexattr_t recursive;
  pthread_mutexattr_init(&recursive);
  pthread_mutexattr_settype(&recursive, PTHREAD_MUTEX_RECURSIVE);
  pthread_mutex_init(&running, &recursive);
  ul_thread_at_signal();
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

static void look_at_inherited(void) {
  static int is_known;
  if (is_known) return;
  is_known = 1;
  char status[4096];
  int file = open("/proc/self/status", O_RDONLY | O_CLOEXEC);
  if (file < 0) return;
  ssize_t length = read(file, status, sizeof status - 1);
  close(file);
  status[length > 0 ? length : 0] = 0;
  char *line = strstr(status, "\nSigIgn:");
  if (!line) return;
  sigset_t ignored = strtoull(line + strlen("\nSigIgn:"), NULL, 16) & ~chosen;
  for (int signal = 1; signal < SIGNALS; signal++)
    if (ignored & bit(signal)) actions[signal].sa_handler = SIG_IGN;
}

int sigaction(int signal, const struct sigaction *action, struct sigaction *previous) {
  if (!valid(signal)) return -1;
  if (previous) look_at_inherited();
  struct sigaction old = actions[signal];
  if (action) {
    if (signal == SIGKILL || signal == SIGSTOP) {
      errno = EINVAL;
      return -1;
    }
    chosen |= bit(signal);
    actions[signal] = *action;
    if (has_handler(signal)) watch();
    apply(signal);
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

int siginterrupt(int signal, int interrupts) {
  if (!valid(signal)) return -1;
  if (interrupts) actions[signal].sa_flags &= ~SA_RESTART;
  else actions[signal].sa_flags |= SA_RESTART;
  return 0;
}

int pause(void) {
  unsigned before = handled;
  while (handled == before) usleep(POLL_MICROSECONDS);
  errno = EINTR;
  return -1;
}

static int change_mask(int how, sigset_t set, sigset_t *mask) {
  switch (how) {
    case SIG_BLOCK: *mask |= set; break;
    case SIG_UNBLOCK: *mask &= ~set; break;
    case SIG_SETMASK: *mask = set; break;
    default: errno = EINVAL; return -1;
  }
  *mask &= ~(bit(SIGKILL) | bit(SIGSTOP));
  return 0;
}

int sigprocmask(int how, const sigset_t *set, sigset_t *previous) {
#ifdef _REENTRANT
  if (!is_main_thread()) {
    if (previous) *previous = blocked_by_thread;
    return set ? change_mask(how, *set, &blocked_by_thread) : 0;
  }
#endif
  sigset_t old = blocked, new = old;
  if (previous) *previous = old;
  if (!set) return 0;
  if (change_mask(how, *set, &new)) return -1;
  blocked = new;
  sigset_t changed = old ^ new;
  if (old & ~new) run_signal_handlers();
  for (int signal = 1; signal < SIGNALS; signal++)
    if (changed & bit(signal)) apply(signal);
  return 0;
}

int pthread_sigmask(int how, const sigset_t *set, sigset_t *previous) {
  return sigprocmask(how, set, previous) ? errno : 0;
}

int sigpending(sigset_t *set) {
  take(0);
  *set = pending & blocked;
  return 0;
}

int sigwait(const sigset_t *set, int *signal) {
  sigset_t previous, taken;
  sigprocmask(SIG_BLOCK, set, &previous);
  while (!(taken = take(*set))) usleep(POLL_MICROSECONDS);
  *signal = __builtin_ctzll(taken) + 1;
  pending |= taken & ~bit(*signal);
  sigprocmask(SIG_SETMASK, &previous, NULL);
  return 0;
}

_Noreturn void __wrap_abort(void) {
  sigset_t set = bit(SIGABRT);
  sigprocmask(SIG_UNBLOCK, &set, NULL);
  __wrap_raise(SIGABRT);
  signal(SIGABRT, SIG_DFL);
  kill(getpid(), SIGABRT);
  __builtin_trap();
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

int pthread_kill(pthread_t thread, int signal) {
  return signal && kill(getpid(), signal) ? errno : 0;
}

int getitimer(int which, struct itimerval *value) {
  int64_t times[4];
  if (checked(ul_call(SYS_getitimer, ul_imm(which), ul_out(times, sizeof times))) < 0) return -1;
  *value = (struct itimerval){ { times[0], times[1] }, { times[2], times[3] } };
  return 0;
}

int setitimer(int which, const struct itimerval *restrict value, struct itimerval *restrict previous) {
  int64_t times[] = { value->it_interval.tv_sec, value->it_interval.tv_usec, value->it_value.tv_sec, value->it_value.tv_usec };
  if (previous && getitimer(which, previous)) return -1;
  return checked(ul_call(SYS_setitimer, ul_imm(which), ul_in(times, sizeof times), ul_imm(0)));
}

unsigned alarm(unsigned seconds) {
  struct itimerval value = { .it_value.tv_sec = seconds }, previous = { 0 };
  setitimer(ITIMER_REAL, &value, &previous);
  return previous.it_value.tv_sec + (previous.it_value.tv_usec >= 500000 || (!previous.it_value.tv_sec && previous.it_value.tv_usec));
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
