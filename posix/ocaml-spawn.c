#define _GNU_SOURCE
#include <caml/mlvalues.h>
#include <caml/unixsupport.h>
#include <errno.h>
#include <fcntl.h>
#include <spawn.h>
#include <stdlib.h>
#include <unistd.h>

static char **strings_of(value list) {
  size_t count = 0;
  for (value rest = list; Is_block(rest); rest = Field(rest, 1)) count++;
  char **strings = malloc((count + 1) * sizeof *strings);
  if (!strings) unix_error(ENOMEM, "spawn", Nothing);
  for (size_t i = 0; i < count; i++, list = Field(list, 1)) strings[i] = (char *)String_val(Field(list, 0));
  strings[count] = NULL;
  return strings;
}

value __wrap_spawn_unix_byte(value *arguments) {
  value environment = arguments[0], directory = arguments[1], program = arguments[2], process_group = arguments[8];
  enum { PATH_TAG = 0 };
  if (Is_block(directory) && Tag_val(directory) != PATH_TAG) unix_error(ENOSYS, "spawn", program);
  char **argv = strings_of(arguments[3]);
  char **envp = Is_block(environment) ? strings_of(Field(environment, 0)) : NULL;
  int streams[3];
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  if (Is_block(directory)) posix_spawn_file_actions_addchdir_np(&actions, String_val(Field(directory, 0)));
  for (int i = 0; i < 3; i++) {
    streams[i] = fcntl(Int_val(arguments[4 + i]), F_DUPFD_CLOEXEC, 3);
    posix_spawn_file_actions_adddup2(&actions, streams[i], i);
  }
  posix_spawnattr_t attributes;
  posix_spawnattr_init(&attributes);
  if (Is_block(process_group)) {
    posix_spawnattr_setflags(&attributes, POSIX_SPAWN_SETPGROUP);
    posix_spawnattr_setpgroup(&attributes, Int_val(Field(process_group, 0)));
  }
  pid_t pid;
  int error = posix_spawn(&pid, String_val(program), &actions, &attributes, argv, envp ? envp : environ);
  for (int i = 0; i < 3; i++) close(streams[i]);
  posix_spawn_file_actions_destroy(&actions);
  free(argv);
  free(envp);
  if (error) unix_error(error, "spawn", program);
  return Val_int(pid);
}
