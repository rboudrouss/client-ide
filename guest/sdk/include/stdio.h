#ifndef CLIENT_IDE_PROGRAM_STDIO_H
#define CLIENT_IDE_PROGRAM_STDIO_H

#define tmpfile deprecated_tmpfile
#define tmpnam deprecated_tmpnam
#include_next <stdio.h>
#undef tmpfile
#undef tmpnam

#define P_tmpdir "/tmp"
#define L_tmpnam 20
#define TMP_MAX 10000

#ifdef __cplusplus
extern "C" {
#endif

FILE *popen(const char *command, const char *mode);
int pclose(FILE *stream);
FILE *tmpfile(void);
char *tmpnam(char *name);

#ifdef __cplusplus
}
#endif

#endif
