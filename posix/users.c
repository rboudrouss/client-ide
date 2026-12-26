#include <grp.h>
#include <pwd.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "linux.h"

enum {
  SYS_getgroups = 158,
  SYS_getuid = 174,
  SYS_geteuid = 175,
  SYS_getgid = 176,
  SYS_getegid = 177,
  MAX_MEMBERS = 64,
};

uid_t getuid(void) { return ul_syscall(SYS_getuid, 0, 0); }
uid_t geteuid(void) { return ul_syscall(SYS_geteuid, 0, 0); }
gid_t getgid(void) { return ul_syscall(SYS_getgid, 0, 0); }
gid_t getegid(void) { return ul_syscall(SYS_getegid, 0, 0); }

int getgroups(int size, gid_t groups[]) {
  return checked(ul_call(SYS_getgroups, ul_imm(size), ul_optional(ul_out, size ? groups : NULL, size * sizeof *groups)));
}

struct database {
  const char *path;
  FILE *file;
  char line[4096];
};

static struct database users = { "/etc/passwd" }, groups = { "/etc/group" };

static void restart(struct database *database) {
  if (database->file) fclose(database->file);
  database->file = NULL;
}

static int next_line(struct database *database, char *fields[], int count) {
  if (!database->file) database->file = fopen(database->path, "re");
  while (database->file && fgets(database->line, sizeof database->line, database->file)) {
    char *rest = database->line;
    rest[strcspn(rest, "\n")] = 0;
    int found = 0;
    while (found < count && rest) fields[found++] = strsep(&rest, ":");
    if (found == count) return 1;
  }
  return 0;
}

struct passwd *getpwent(void) {
  static struct passwd user;
  char *fields[7];
  if (!next_line(&users, fields, 7)) return NULL;
  user = (struct passwd){ fields[0], fields[1], atoi(fields[2]), atoi(fields[3]), fields[4], fields[5], fields[6] };
  return &user;
}

void setpwent(void) { restart(&users); }
void endpwent(void) { restart(&users); }

struct passwd *getpwuid(uid_t uid) {
  struct passwd *user;
  setpwent();
  while ((user = getpwent()) && user->pw_uid != uid);
  endpwent();
  return user;
}

struct passwd *getpwnam(const char *name) {
  struct passwd *user;
  setpwent();
  while ((user = getpwent()) && strcmp(user->pw_name, name));
  endpwent();
  return user;
}

struct group *getgrent(void) {
  static struct group group;
  static char *members[MAX_MEMBERS + 1];
  char *fields[4];
  if (!next_line(&groups, fields, 4)) return NULL;
  int count = 0;
  for (char *member; count < MAX_MEMBERS && (member = strsep(&fields[3], ","));)
    if (*member) members[count++] = member;
  members[count] = NULL;
  group = (struct group){ fields[0], fields[1], atoi(fields[2]), members };
  return &group;
}

void setgrent(void) { restart(&groups); }
void endgrent(void) { restart(&groups); }

struct group *getgrgid(gid_t gid) {
  struct group *group;
  setgrent();
  while ((group = getgrent()) && group->gr_gid != gid);
  endgrent();
  return group;
}

struct group *getgrnam(const char *name) {
  struct group *group;
  setgrent();
  while ((group = getgrent()) && strcmp(group->gr_name, name));
  endgrent();
  return group;
}

char *getlogin(void) {
  struct passwd *user = getpwuid(getuid());
  return user ? user->pw_name : NULL;
}
