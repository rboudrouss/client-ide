#ifndef CLIENT_IDE_GIT_WASI_H
#define CLIENT_IDE_GIT_WASI_H

#include <pthread.h>
#include <stdlib.h>
#include <unistd.h>

int mkstemp(char *template);
char *mkdtemp(char *template);
int execl(const char *path, const char *arg, ...);
int execlp(const char *file, const char *arg, ...);

int create_thread(pthread_t *thread, const pthread_attr_t *attributes, void *(*start)(void *), void *argument);
_Noreturn void exit_thread(void *result);
#define pthread_create create_thread
#define pthread_exit exit_thread

#endif
