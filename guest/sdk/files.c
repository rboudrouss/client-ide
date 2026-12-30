#include <stdlib.h>
#include <stdio.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <spawn.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

#define LETTERS "abcdefghijklmnopqrstuvwxyz0123456789"
#define LETTERS_CHOSEN 6
#define ATTEMPTS 100

extern char **environ;

struct child {
  FILE *stream;
  pid_t pid;
  struct child *next;
};

static struct child *children;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;

static void choose_letters(char *place) {
  for (int i = 0; i < LETTERS_CHOSEN; i++) place[i] = LETTERS[arc4random_uniform(sizeof LETTERS - 1)];
}

static int open_new(char *template, int suffix, int flags) {
  int length = strlen(template) - suffix - LETTERS_CHOSEN;
  if (length < 0 || memcmp(template + length, "XXXXXX", LETTERS_CHOSEN)) return errno = EINVAL, -1;
  for (int attempt = 0; attempt < ATTEMPTS; attempt++) {
    choose_letters(template + length);
    int fd = open(template, O_RDWR | O_CREAT | O_EXCL | flags, 0600);
    if (fd >= 0 || errno != EEXIST) return fd;
  }
  return -1;
}

int mkostemp(char *template, int flags) { return open_new(template, 0, flags); }
int mkstemps(char *template, int suffix) { return open_new(template, suffix, 0); }
int mkstemp(char *template) { return open_new(template, 0, 0); }

FILE *tmpfile(void) {
  char path[] = P_tmpdir "/tmpfile.XXXXXX";
  int fd = mkstemp(path);
  if (fd < 0) return NULL;
  unlink(path);
  return fdopen(fd, "w+");
}

char *tmpnam(char *name) {
  static char kept[L_tmpnam];
  if (!name) name = kept;
  strcpy(name, P_tmpdir "/tmpnam_");
  char *place = name + strlen(name);
  place[LETTERS_CHOSEN] = 0;
  for (int attempt = 0; attempt < ATTEMPTS; attempt++) {
    choose_letters(place);
    if (access(name, F_OK) && errno == ENOENT) return name;
  }
  return NULL;
}

static int spawn_shell(pid_t *pid, const char *command, int inherited, int replaced) {
  posix_spawn_file_actions_t actions;
  posix_spawn_file_actions_init(&actions);
  posix_spawn_file_actions_adddup2(&actions, inherited, replaced);
  char *arguments[] = {"sh", "-c", (char *)command, NULL};
  int problem = posix_spawn(pid, "/bin/sh", &actions, NULL, arguments, environ);
  posix_spawn_file_actions_destroy(&actions);
  return problem;
}

FILE *popen(const char *command, const char *mode) {
  if (*mode != 'r' && *mode != 'w') return errno = EINVAL, NULL;
  int writes = *mode == 'w', ends[2];
  struct child *child = malloc(sizeof *child);
  if (!child) return NULL;
  if (pipe2(ends, O_CLOEXEC)) return free(child), NULL;
  int problem = spawn_shell(&child->pid, command, ends[!writes], !writes);
  close(ends[!writes]);
  child->stream = problem ? NULL : fdopen(ends[writes], writes ? "w" : "r");
  if (!child->stream) {
    close(ends[writes]);
    free(child);
    if (problem) errno = problem;
    return NULL;
  }
  pthread_mutex_lock(&lock);
  child->next = children;
  children = child;
  pthread_mutex_unlock(&lock);
  return child->stream;
}

int pclose(FILE *stream) {
  pthread_mutex_lock(&lock);
  struct child **link = &children;
  while (*link && (*link)->stream != stream) link = &(*link)->next;
  struct child *child = *link;
  if (child) *link = child->next;
  pthread_mutex_unlock(&lock);
  if (!child) return errno = ECHILD, -1;
  pid_t pid = child->pid;
  free(child);
  fclose(stream);
  int status;
  while (waitpid(pid, &status, 0) < 0) if (errno != EINTR) return -1;
  return status;
}
