#include <limits.h>
#include <pty.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <termios.h>
#include <unistd.h>
#include "linux.h"

enum { SYS_ioctl = 29, KERNEL_TERMIOS_SIZE = 36 };

int __wrap_ioctl(int fd, int request, ...) {
  va_list arguments;
  va_start(arguments, request);
  void *pointer = va_arg(arguments, void *);
  va_end(arguments);
  struct ul_arg argument;
  switch ((unsigned)request) {
    case TCGETS: argument = ul_out(pointer, KERNEL_TERMIOS_SIZE); break;
    case TCSETS: case TCSETSW: case TCSETSF: argument = ul_in(pointer, KERNEL_TERMIOS_SIZE); break;
    case TIOCGWINSZ: argument = ul_out(pointer, sizeof(struct winsize)); break;
    case TIOCSWINSZ: argument = ul_in(pointer, sizeof(struct winsize)); break;
    case TIOCGPGRP: case TIOCGPTN: case FIONREAD: argument = ul_out(pointer, sizeof(int)); break;
    case TIOCSPGRP: case TIOCSPTLCK: case FIONBIO: argument = ul_in(pointer, sizeof(int)); break;
    case TCSBRK: case TCFLSH: case TIOCSCTTY: argument = ul_imm((intptr_t)pointer); break;
    default: errno = ENOTTY; return -1;
  }
  return checked(ul_call(SYS_ioctl, ul_imm(fd), ul_imm((unsigned)request), argument));
}

int __wrap_isatty(int fd) {
  char settings[KERNEL_TERMIOS_SIZE];
  return !__wrap_ioctl(fd, TCGETS, settings);
}

int tcgetattr(int fd, struct termios *settings) {
  *settings = (struct termios){ 0 };
  if (__wrap_ioctl(fd, TCGETS, settings)) return -1;
  settings->c_ispeed = settings->c_ospeed = settings->c_cflag & CBAUD;
  return 0;
}

int tcsetattr(int fd, int when, const struct termios *settings) {
  return __wrap_ioctl(fd, TCSETS + when, settings);
}

int tcsendbreak(int fd, int duration) {
  return __wrap_ioctl(fd, TCSBRK, 0);
}

int tcdrain(int fd) {
  return __wrap_ioctl(fd, TCSBRK, 1);
}

int tcflush(int fd, int queue) {
  return __wrap_ioctl(fd, TCFLSH, queue);
}

int tcflow(int fd, int action) {
  errno = ENOTSUP;
  return -1;
}

speed_t cfgetispeed(const struct termios *settings) {
  return settings->c_cflag & CBAUD;
}

speed_t cfgetospeed(const struct termios *settings) {
  return settings->c_cflag & CBAUD;
}

int cfsetospeed(struct termios *settings, speed_t speed) {
  settings->c_cflag = (settings->c_cflag & ~CBAUD) | speed;
  return 0;
}

int cfsetispeed(struct termios *settings, speed_t speed) {
  return speed ? cfsetospeed(settings, speed) : 0;
}

void cfmakeraw(struct termios *settings) {
  settings->c_iflag &= ~(IGNBRK | BRKINT | PARMRK | ISTRIP | INLCR | IGNCR | ICRNL | IXON);
  settings->c_oflag &= ~OPOST;
  settings->c_lflag &= ~(ECHO | ECHONL | ICANON | ISIG | IEXTEN);
  settings->c_cflag = (settings->c_cflag & ~(CSIZE | PARENB)) | CS8;
  settings->c_cc[VMIN] = 1;
  settings->c_cc[VTIME] = 0;
}

pid_t tcgetpgrp(int fd) {
  int group;
  return __wrap_ioctl(fd, TIOCGPGRP, &group) ? -1 : group;
}

int tcsetpgrp(int fd, pid_t group) {
  int value = group;
  return __wrap_ioctl(fd, TIOCSPGRP, &value);
}

int ttyname_r(int fd, char *name, size_t size) {
  char link[32];
  if (!isatty(fd)) return errno;
  snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
  ssize_t length = readlink(link, name, size);
  if (length < 0) return errno;
  if ((size_t)length == size) return ERANGE;
  name[length] = 0;
  return 0;
}

char *ttyname(int fd) {
  static char name[PATH_MAX];
  int error = ttyname_r(fd, name, sizeof name);
  if (!error) return name;
  errno = error;
  return NULL;
}

int posix_openpt(int flags) {
  return open("/dev/ptmx", flags);
}

int grantpt(int fd) {
  return 0;
}

int unlockpt(int fd) {
  int locked = 0;
  return __wrap_ioctl(fd, TIOCSPTLCK, &locked);
}

int ptsname_r(int fd, char *name, size_t size) {
  int number;
  if (__wrap_ioctl(fd, TIOCGPTN, &number)) return errno;
  return snprintf(name, size, "/dev/pts/%d", number) < (int)size ? 0 : ERANGE;
}

char *ptsname(int fd) {
  static char name[32];
  int error = ptsname_r(fd, name, sizeof name);
  if (!error) return name;
  errno = error;
  return NULL;
}

int openpty(int *terminal, int *side, char *name, const struct termios *settings, const struct winsize *size) {
  char path[32];
  *terminal = posix_openpt(O_RDWR);
  if (*terminal < 0) return -1;
  *side = unlockpt(*terminal) || ptsname_r(*terminal, path, sizeof path) ? -1 : open(path, O_RDWR);
  if (*side < 0) {
    close(*terminal);
    return -1;
  }
  if (name) strcpy(name, path);
  if (settings) tcsetattr(*side, TCSANOW, settings);
  if (size) __wrap_ioctl(*side, TIOCSWINSZ, (void *)size);
  return 0;
}
