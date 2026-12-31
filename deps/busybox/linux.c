#include <errno.h>
#include <fcntl.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

#include "linux.h"

#define V9FS_MAGIC 0x01021997

extern char **environ;

static struct piped { FILE *file; pid_t child; struct piped *next; } *all_piped;

FILE *popen(const char *command, const char *mode) {
  int is_read = *mode == 'r', ends[2];
  if (pipe2(ends, O_CLOEXEC)) return NULL;
  struct piped *piped = malloc(sizeof *piped);
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, ends[is_read], is_read);
  int error = posix_spawn(&piped->child, "/bin/sh", &actions, NULL, (char *[]){ "sh", "-c", (char *)command, NULL }, environ);
  posix_spawn_file_actions_destroy(&actions);
  close(ends[is_read]);
  if (error) {
    close(ends[!is_read]);
    free(piped);
    errno = error;
    return NULL;
  }
  piped->file = fdopen(ends[!is_read], mode);
  piped->next = all_piped;
  all_piped = piped;
  return piped->file;
}

int pclose(FILE *file) {
  for (struct piped **at = &all_piped; *at; at = &(*at)->next) {
    if ((*at)->file != file) continue;
    struct piped *piped = *at;
    *at = piped->next;
    fclose(file);
    int status;
    pid_t ended;
    while ((ended = waitpid(piped->child, &status, 0)) < 0 && errno == EINTR);
    free(piped);
    return ended < 0 ? -1 : status;
  }
  errno = ECHILD;
  return -1;
}

pid_t spawn_between(char **argv, int input, int output, int closed) {
  pid_t child;
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  if (closed >= 0) posix_spawn_file_actions_addclose(&actions, closed);
  if (output == 0) output = dup(output);
  if (input > 0) posix_spawn_file_actions_adddup2(&actions, input, 0);
  if (output > 1) posix_spawn_file_actions_adddup2(&actions, output, 1);
  int error = posix_spawnp(&child, *argv, &actions, NULL, argv, environ);
  posix_spawn_file_actions_destroy(&actions);
  errno = error;
  return error ? -1 : child;
}

int mkstemp(char *template) {
  static const char letters[] = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  char *end = template + strlen(template) - 6;
  for (int tries = 0; tries < 100; tries++) {
    unsigned char random[6];
    getentropy(random, sizeof random);
    for (int i = 0; i < 6; i++) end[i] = letters[random[i] % (sizeof letters - 1)];
    int file = open(template, O_RDWR | O_CREAT | O_EXCL, 0600);
    if (file >= 0 || errno != EEXIST) return file;
  }
  return -1;
}

void empty_at_once(const char *directory) {
  static const char name[] = "/.client-ide-empty";
  struct stat status;
  int64_t mounted[15] = {0};
  char path[4096];
  size_t length = strlen(directory);
  if (length + sizeof name > sizeof path || lstat(directory, &status) || !S_ISDIR(status.st_mode)) return;
  struct ul_arg arguments[] = {{ UL_IN, length + 1, ul_address(directory) }, { UL_OUT, sizeof mounted, ul_address(mounted) }};
  if (ul_syscall(SYS_statfs, 2, ul_address(arguments)) < 0 || mounted[0] != V9FS_MAGIC) return;
  memcpy(path, directory, length);
  memcpy(path + length, name, sizeof name);
  mkdir(path, 0700);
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
