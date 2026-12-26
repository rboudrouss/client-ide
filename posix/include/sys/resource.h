#ifndef CLIENT_IDE_SYS_RESOURCE_H
#define CLIENT_IDE_SYS_RESOURCE_H

#include <sys/time.h>

#ifdef __cplusplus
extern "C" {
#endif

#define RUSAGE_SELF 0
#define RUSAGE_CHILDREN (-1)

struct rusage {
  struct timeval ru_utime;
  struct timeval ru_stime;
  long long ru_maxrss;
  long long ru_minflt;
  long long ru_majflt;
  long long ru_inblock;
  long long ru_oublock;
  long long ru_nvcsw;
  long long ru_nivcsw;
};

int getrusage(int who, struct rusage *usage);

#ifdef __cplusplus
}
#endif

#endif
