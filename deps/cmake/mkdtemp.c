#include <stdlib.h>
#include <sys/stat.h>

#include "cmake_functions.h"

char *mkdtemp(char *template) {
  return mktemp(template) && !mkdir(template, 0700) ? template : NULL;
}
