#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define FOR_SHORT_RUNS "-XX:+NeverActAsServerClassMachine"
#define FOR_LONG_RUNS "-XX:+UseSerialGC"

static int ends_with(const char *text, const char *end) {
  size_t size = strlen(text), end_size = strlen(end);
  return size >= end_size && !strcmp(text + size - end_size, end);
}

static int takes_value(const char *option) {
  static const char *const options[] = {
    "-cp", "-classpath", "--class-path", "-p", "--module-path", "--upgrade-module-path", "--add-modules", "--add-exports", "--add-opens", "--add-reads",
    "--enable-native-access", "--limit-modules", "--patch-module", "--source",
  };
  for (size_t i = 0; i < sizeof options / sizeof *options; i++)
    if (!strcmp(option, options[i])) return 1;
  return 0;
}

static int chooses_collector(const char *option) {
  return !strncmp(option, "-XX:+Use", 8) && ends_with(option, "GC");
}

static const char *best_option(char **arguments) {
  const char *best = FOR_LONG_RUNS;
  for (; *arguments; arguments++) {
    if (chooses_collector(*arguments)) return NULL;
    if (**arguments != '-') {
      if (ends_with(*arguments, ".java")) best = FOR_SHORT_RUNS;
      break;
    }
    if (takes_value(*arguments) && arguments[1]) arguments++;
  }
  return best;
}

int main(int argc, char **argv) {
  char program[PATH_MAX];
  ssize_t size = readlink("/proc/self/exe", program, sizeof program - sizeof ".jdk");
  if (size < 0) {
    perror("/proc/self/exe");
    return 1;
  }
  program[size] = 0;
  const char *option = ends_with(program, "/javac") ? "-J" FOR_SHORT_RUNS : best_option(argv + 1);
  strcat(program, ".jdk");
  char **arguments = malloc((argc + 2) * sizeof *arguments), **next = arguments;
  if (!arguments) return 1;
  *next++ = argv[0];
  if (option) *next++ = (char *)option;
  memcpy(next, argv + 1, argc * sizeof *arguments);
  execv(program, arguments);
  perror(program);
  return 1;
}
