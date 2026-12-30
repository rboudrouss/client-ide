#include <stdlib.h>
#include <sysexits.h>
#include <unistd.h>
#include <wasi/api.h>

extern char **environ;
__attribute__((weak)) int __main_argc_argv(int argc, char **argv);
__attribute__((weak)) int main_with_environment(int argc, char **argv, char **environment) __asm__("main");

int __main_void(void) {
  __wasi_size_t count, size;
  if (__wasi_args_sizes_get(&count, &size)) _Exit(EX_OSERR);
  char **arguments = calloc(count + 1, sizeof *arguments), *text = malloc(size);
  if (!arguments || !text || __wasi_args_get((uint8_t **)arguments, (uint8_t *)text)) _Exit(EX_OSERR);
  if (__main_argc_argv) return __main_argc_argv(count, arguments);
  return main_with_environment(count, arguments, environ);
}
