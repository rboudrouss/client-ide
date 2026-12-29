#include <pwd.h>
#include <stddef.h>
#include <sys/ioctl.h>

#define MAXHOSTNAMELEN 255
#define XOS_USE_MTSAFE_PWDAPI 1

static inline int copy_user(const struct passwd *user, struct passwd *copy, struct passwd **result) {
  if (user) *copy = *user;
  *result = user ? copy : NULL;
  return 0;
}

static inline int getpwuid_r(uid_t uid, struct passwd *copy, char *buffer, size_t size, struct passwd **result) {
  return copy_user(getpwuid(uid), copy, result);
}

static inline int getpwnam_r(const char *name, struct passwd *copy, char *buffer, size_t size, struct passwd **result) {
  return copy_user(getpwnam(name), copy, result);
}
