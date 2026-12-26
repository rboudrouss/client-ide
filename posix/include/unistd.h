#ifndef CLIENT_IDE_UNISTD_H
#define CLIENT_IDE_UNISTD_H

#ifndef _WASI_EMULATED_GETPID
#define _WASI_EMULATED_GETPID
#endif
#include_next <unistd.h>

#ifdef __cplusplus
extern "C" {
#endif

pid_t getppid(void);

#ifdef __cplusplus
}
#endif

#endif
