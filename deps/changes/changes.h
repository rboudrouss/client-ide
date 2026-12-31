#ifndef CLIENT_IDE_CHANGES_H
#define CLIENT_IDE_CHANGES_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* Changes to files, kept and then made by the kernel's side in one call. Those of a directory follow its CHANGE_DIRECTORY. */

enum change_kind {
  CHANGE_DIRECTORY = 1, CHANGE_FILE, CHANGE_SYMLINK, CHANGE_LINK, CHANGE_RENAME, CHANGE_UNLINK, CHANGE_RMDIR, CHANGE_MKDIR,
};

enum { CHANGE_KEEP_OWNER = 0xffffffff, CHANGE_FILE_MAX = 256 << 10 };

struct change {
  uint32_t kind, mode, uid, gid;
  int64_t mtime;
  uint32_t name_size, data_size;
};

struct changes {
  uint8_t *bytes;
  size_t used, last;
  char *directory;
  size_t directory_length;
  bool in_directory;
  int root;
  int (*open_directory)(void *context, const char *path, size_t length);
  void (*failed)(void *context, const struct change *change, const char *directory, const char *name, int error);
  void *context;
};

void changes_in(struct changes *changes, const char *directory, size_t length);
void *changes_add(struct changes *changes, struct change change, const char *name);
void changes_drop_last(struct changes *changes);
void changes_make(struct changes *changes);

#endif
