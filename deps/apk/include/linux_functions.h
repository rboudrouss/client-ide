#pragma once
#include <grp.h>
#include <linux_errno.h>
#include <pwd.h>
#include <sys/types.h>

#define ENODATA (ERRNO_ABSENT_FROM_WASI + 61)
#define fgetpwent(file) getpwent()
#define fgetgrent(file) getgrent()

mode_t umask(mode_t mask);
void sync(void);
