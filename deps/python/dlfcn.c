#include <stddef.h>
#include <string.h>
#include <tcl.h>
#include <tk.h>

#define NAME(name) { #name, (void *)name }

static const struct { const char *name; void *address; } program[] = {
  NAME(Tcl_AppendResult),
  NAME(Tcl_CreateCommand),
  NAME(Tcl_SetVar),
  NAME(Tcl_SetVar2),
  NAME(Tk_FindPhoto),
  NAME(Tk_PhotoGetImage),
  NAME(Tk_PhotoPutBlock),
  NAME(XCloseDisplay),
  NAME(XOpenDisplay),
};

void *dlopen(const char *path, int flags) {
  return !path || strcmp(path, "libX11.so.6") == 0 ? (void *)program : NULL;
}

void *dlsym(void *restrict library, const char *restrict name) {
  for (size_t i = 0; i < sizeof program / sizeof *program; i++) if (strcmp(program[i].name, name) == 0) return program[i].address;
  return NULL;
}

int dlclose(void *library) {
  return 0;
}
