#ifndef CLIENT_IDE_SIGNAL_H
#define CLIENT_IDE_SIGNAL_H

#ifndef _WASI_EMULATED_SIGNAL
#define _WASI_EMULATED_SIGNAL
#endif
#include_next <signal.h>
#include <sys/types.h>

#ifdef __cplusplus
extern "C" {
#endif

int kill(pid_t pid, int signal);

#ifdef __cplusplus
}
#endif

#endif
