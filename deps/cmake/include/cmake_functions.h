#pragma once
#include <grp.h>
#include <pwd.h>
#include <setjmp.h>
#include <stddef.h>
#include <sys/socket.h>

#ifdef __cplusplus
extern "C" {
#endif
#include <ifaddrs.h>
#include "linux_functions.h"
char *mkdtemp(char *template_);
#ifdef __cplusplus
}
#endif
