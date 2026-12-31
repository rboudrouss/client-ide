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
