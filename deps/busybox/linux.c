#include <errno.h>
#include <fcntl.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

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
