#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "wasi_files.h"

FILE *tmpfile(void) {
  char path[] = "/tmp/tmpfileXXXXXX";
  int file = mkstemp(path);
  if (file < 0) return NULL;
  unlink(path);
  return fdopen(file, "w+");
}

char *name_from_path(char *program) {
  char *name = strrchr(program, '/');
  if (!name || name == program) return program;
  size_t length = name - program;
  for (const char *directory = getenv("PATH"); directory; directory = strchr(directory, ':')) {
    directory += *directory == ':';
    if (strcspn(directory, ":") == length && !strncmp(directory, program, length)) return name + 1;
    if (!*directory) break;
  }
  return program;
}
