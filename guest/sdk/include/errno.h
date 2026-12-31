#ifndef CLIENT_IDE_ERRNO_H
#define CLIENT_IDE_ERRNO_H

#include_next <errno.h>

#ifdef __PIC__
#ifdef __cplusplus
extern "C"
#endif
int *__errno_location(void);
#undef errno
#define errno (*__errno_location())
#endif

#endif
