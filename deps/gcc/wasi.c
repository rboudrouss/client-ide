#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include "plugin-api.h"

int mkstemp(char *template);
char *name_from_path(char *program);
int __real___main_argc_argv(int count, char **arguments);
enum ld_plugin_status onload(struct ld_plugin_tv *);

char *mkdtemp(char *template) {
  int file = mkstemp(template);
  if (file < 0) return NULL;
  close(file);
  unlink(template);
  return mkdir(template, 0700) ? NULL : template;
}

FILE *tmpfile(void) {
  char path[] = "/tmp/tmpfileXXXXXX";
  int file = mkstemp(path);
  if (file < 0) return NULL;
  unlink(path);
  return fdopen(file, "w+");
}

void *dlopen(const char *path, int mode) {
  const char *name = strrchr(path, '/');
  if (strcmp(name ? name + 1 : path, "liblto_plugin.so") || access(path, R_OK)) return NULL;
  return onload;
}

void *dlsym(void *library, const char *name) {
  return !strcmp(name, "onload") ? library : NULL;
}

int dlclose(void *library) {
  return 0;
}

char *dlerror(void) {
  return "only the plugin of GCC can be loaded";
}

int __wrap___main_argc_argv(int count, char **arguments) {
  *arguments = name_from_path(*arguments);
  return __real___main_argc_argv(count, arguments);
}
