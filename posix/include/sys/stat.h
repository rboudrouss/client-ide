#ifndef CLIENT_IDE_SYS_STAT_H
#define CLIENT_IDE_SYS_STAT_H

#include_next <sys/stat.h>

#ifdef __cplusplus
extern "C" {
#endif

mode_t umask(mode_t mask);

#ifdef __cplusplus
}
#endif

#endif
