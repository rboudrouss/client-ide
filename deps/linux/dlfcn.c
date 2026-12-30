#include <dlfcn.h>
#include <errno.h>
#include <limits.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include "libraries.h"

#define MAGIC_SIZE 4

struct opened_library {
  char *path;
  struct opened_library *next;
};

struct found_symbol {
  const char *library, *name;
  unsigned entry;
  struct addition addition;
};

__attribute__((import_module("client-ide"), import_name("find_symbol")))
unsigned find_symbol(const char *library, const char *name, unsigned known);

__attribute__((weak)) const char included_library[] = "libc";
__attribute__((weak)) void require_linux(void) {}

static struct opened_library program, *opened;
static _Thread_local char problem[PATH_MAX + 128];
static _Thread_local bool has_problem;

static void *fail(const char *format, const char *subject, const char *detail) {
  snprintf(problem, sizeof problem, format, subject, detail);
  has_problem = true;
  return NULL;
}

static bool is_part_of_program(const char *path) {
  static const char *const names[] = { "libc", "libcrypt", "libdl", "libm", "libpthread", "librt", "libutil" };
  const char *slash = strrchr(path, '/'), *name = slash ? slash + 1 : path;
  size_t length = strcspn(name, ".");
  if (strlen(included_library) == length && !strncmp(included_library, name, length)) return true;
  if (name[length] && strncmp(name + length, ".so", 3) && strncmp(name + length, ".musl", 5)) return false;
  for (size_t i = 0; i < sizeof names / sizeof *names; i++) if (strlen(names[i]) == length && !strncmp(names[i], name, length)) return true;
  return false;
}

static bool find_in(const char *directories, const char *name, char *path) {
  while (directories && *directories) {
    size_t length = strcspn(directories, ":");
    if (length && snprintf(path, PATH_MAX, "%.*s/%s", (int)length, directories, name) < PATH_MAX && !access(path, R_OK)) return true;
    directories += length + (directories[length] == ':');
  }
  return false;
}

static void *open_file(const char *path) {
  char magic[MAGIC_SIZE] = {0};
  int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return fail("Error loading shared library %s: %s", path, strerror(errno));
  ssize_t length = read(fd, magic, sizeof magic);
  close(fd);
  if (length == MAGIC_SIZE && !memcmp(magic, "\177ELF", MAGIC_SIZE)) {
    require_linux();
    return fail("%s is a library for the emulated processor, which a WebAssembly program cannot load%s", path, "");
  }
  if (length != MAGIC_SIZE || memcmp(magic, "\0asm", MAGIC_SIZE)) return fail("Error loading shared library %s: %s", path, "Exec format error");
  for (struct opened_library *library = opened; library; library = library->next) if (!strcmp(library->path, path)) return library;
  struct opened_library *library = malloc(sizeof *library);
  if (!library || !link_library(path, path, NULL)) {
    free(library);
    return fail("Error loading shared library %s: %s", path, link_problem());
  }
  *library = (struct opened_library){ strdup(path), opened };
  return opened = library;
}

void *dlopen(const char *name, int flags) {
  if (!name || is_part_of_program(name)) return &program;
  char path[PATH_MAX];
  if (strchr(name, '/')) return realpath(name, path) ? open_file(path) : fail("Error loading shared library %s: %s", name, strerror(errno));
  if (find_in(getenv("LD_LIBRARY_PATH"), name, path) || find_in(SHARED_LIBRARIES ":/usr/local/lib:/lib:/usr/lib", name, path)) return open_file(path);
  return fail("Error loading shared library %s: %s", name, "No such file or directory");
}

static void find_again(struct addition *addition) {
  struct found_symbol *symbol = (struct found_symbol *)((char *)addition - offsetof(struct found_symbol, addition));
  find_symbol(symbol->library, symbol->name, symbol->entry);
}

void *dlsym(void *restrict handle, const char *restrict name) {
  const struct opened_library *library = handle;
  const char *path = !library || library == RTLD_NEXT ? NULL : library->path;
  lock_additions();
  unsigned found = find_symbol(path, name, 0);
  struct found_symbol *symbol = found ? calloc(1, sizeof *symbol) : NULL;
  if (symbol) {
    *symbol = (struct found_symbol){ path, strdup(name), found, { find_again } };
    record_addition(&symbol->addition);
  }
  unlock_additions();
  if (found) return (void *)(uintptr_t)found;
  if (!path) require_linux();
  return fail("Symbol not found: %s%s", name, "");
}

char *dlerror(void) {
  char *message = has_problem ? problem : NULL;
  has_problem = false;
  return message;
}

int dlclose(void *handle) {
  return 0;
}
