#include <spawn.h>
#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;
static pid_t children[1024];

FILE *popen(const char *command, const char *mode) {
  int ends[2], reads = *mode == 'r';
  if (pipe(ends)) return NULL;
  int kept = ends[!reads], given = ends[reads];
  pid_t child;
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, given, reads);
  posix_spawn_file_actions_addclose(&actions, kept);
  int error = posix_spawn(&child, "/bin/sh", &actions, NULL, (char *[]){ "sh", "-c", (char *)command, NULL }, environ);
  posix_spawn_file_actions_destroy(&actions);
  close(given);
  FILE *file = error ? NULL : fdopen(kept, mode);
  if (!file) close(kept);
  else children[kept] = child;
  return file;
}

int pclose(FILE *file) {
  int status, opened = fileno(file);
  fclose(file);
  return waitpid(children[opened], &status, 0) < 0 ? -1 : status;
}
