#ifndef CLIENT_IDE_PROGRAM_STDLIB_H
#define CLIENT_IDE_PROGRAM_STDLIB_H

#include_next <stdlib.h>

#ifdef __cplusplus
extern "C" {
#endif

int mkstemp(char *template_);
int mkostemp(char *template_, int flags);
int mkstemps(char *template_, int suffix);

#ifdef __cplusplus
}
#endif

#endif
