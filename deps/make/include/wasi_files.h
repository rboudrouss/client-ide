#pragma once

int mkstemp(char *template);
struct _IO_FILE *tmpfile(void);
char *name_from_path(char *program);
#define initialize_main(count, arguments) (**(arguments) = name_from_path(**(arguments)))
#define bsd_signal signal
