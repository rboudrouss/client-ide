#ifndef CLIENT_IDE_PTY_H
#define CLIENT_IDE_PTY_H

#include <sys/ioctl.h>
#include <termios.h>

#ifdef __cplusplus
extern "C" {
#endif

int openpty(int *terminal, int *side, char *name, const struct termios *settings, const struct winsize *size);

#ifdef __cplusplus
}
#endif

#endif
