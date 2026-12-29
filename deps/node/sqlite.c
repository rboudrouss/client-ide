#include <sqlite3.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define IMPORT(name) __attribute__((import_module("client-ide"), import_name(#name)))
#define LONGEST_PATH 4096
#define SECTOR 4096
#define FROM_JAVASCRIPT 2

IMPORT(open) int host_open(const char *name, int flags, int *opened);
IMPORT(close) int host_close(int file);
IMPORT(read) int host_read(int file, void *to, int size, double offset);
IMPORT(write) int host_write(int file, const void *from, int size, double offset);
IMPORT(truncate) int host_truncate(int file, double size);
IMPORT(sync) int host_sync(int file);
IMPORT(size) double host_size(int file);
IMPORT(lock) int host_lock(int file, int level);
IMPORT(unlock) int host_unlock(int file, int level);
IMPORT(isReserved) int host_is_reserved(int file);
IMPORT(hasLog) int host_has_log(int file);
IMPORT(remove) int host_remove(const char *name);
IMPORT(access) int host_access(const char *name, int flags);
IMPORT(resolve) int host_resolve(const char *name, char *to, int size);
IMPORT(random) void host_random(void *to, int size);
IMPORT(sleep) void host_sleep(double microseconds);
IMPORT(now) double host_now(void);
IMPORT(offset) int host_offset(double seconds);
IMPORT(call) void host_call(int function, int part, sqlite3_context *context, int count, sqlite3_value **values);
IMPORT(forget) void host_forget(int function);
IMPORT(authorize) int host_authorize(int id, int action, const char *first, const char *second, const char *database, const char *trigger);
IMPORT(chooses) int host_chooses(int id, const char *table);
IMPORT(settles) int host_settles(int id, int kind);
IMPORT(changed) void host_changed(int id, int kind, const char *database, const char *table, double row);
IMPORT(connect) int host_connect(int module, sqlite3 *database, int count, const char *const *names, int *parameters);
IMPORT(refusal) char *host_refusal(int table, int parameter);
IMPORT(scan) int host_scan(int table, int cursor, int given, sqlite3_value **values);
IMPORT(advance) int host_advance(int cursor);
IMPORT(column) int host_column(int cursor, sqlite3_context *context, int column);

struct file {
  sqlite3_file base;
  int id;
  struct log *log;
};

#define REGIONS 1024
struct log {
  struct log *next;
  int users, regions, readers[SQLITE_SHM_NLOCK], writers[SQLITE_SHM_NLOCK];
  void *region[REGIONS];
  char name[];
};
static struct log *logs;

static struct file *file_of(sqlite3_file *file) { return (struct file *)file; }
static int file_close(sqlite3_file *file) { return host_close(file_of(file)->id); }
static int file_write(sqlite3_file *file, const void *from, int size, sqlite3_int64 offset) { return host_write(file_of(file)->id, from, size, offset); }
static int file_truncate(sqlite3_file *file, sqlite3_int64 size) { return host_truncate(file_of(file)->id, size); }
static int file_sync(sqlite3_file *file, int flags) { return host_sync(file_of(file)->id); }
static int file_lock(sqlite3_file *file, int level) { return host_lock(file_of(file)->id, level); }
static int file_unlock(sqlite3_file *file, int level) { return host_unlock(file_of(file)->id, level); }
static int file_control(sqlite3_file *file, int operation, void *argument) { return SQLITE_NOTFOUND; }
static int file_sector(sqlite3_file *file) { return SECTOR; }
static int file_traits(sqlite3_file *file) { return SQLITE_IOCAP_UNDELETABLE_WHEN_OPEN | SQLITE_IOCAP_SAFE_APPEND | SQLITE_IOCAP_POWERSAFE_OVERWRITE; }

static int file_read(sqlite3_file *file, void *to, int size, sqlite3_int64 offset) {
  int count = host_read(file_of(file)->id, to, size, offset);
  if (count < 0) return SQLITE_IOERR_READ;
  if (count == size) return SQLITE_OK;
  memset((char *)to + count, 0, size - count);
  return SQLITE_IOERR_SHORT_READ;
}

static int file_size(sqlite3_file *file, sqlite3_int64 *size) {
  *size = host_size(file_of(file)->id);
  return *size < 0 ? SQLITE_IOERR_FSTAT : SQLITE_OK;
}

static int file_reserved(sqlite3_file *file, int *is_reserved) {
  *is_reserved = host_is_reserved(file_of(file)->id);
  return SQLITE_OK;
}

static int log_map(sqlite3_file *given, int region, int size, int extends, void volatile **mapped) {
  struct log *log = file_of(given)->log;
  *mapped = NULL;
  if (region >= REGIONS) return SQLITE_FULL;
  if (region >= log->regions && !extends) return SQLITE_OK;
  for (; log->regions <= region; log->regions++) if (!(log->region[log->regions] = calloc(1, size))) return SQLITE_NOMEM;
  *mapped = log->region[region];
  return SQLITE_OK;
}

static int log_lock(sqlite3_file *given, int first, int count, int flags) {
  struct log *log = file_of(given)->log;
  int is_shared = flags & SQLITE_SHM_SHARED, change = flags & SQLITE_SHM_LOCK ? 1 : -1;
  for (int i = first; change > 0 && i < first + count; i++) if (log->writers[i] || (!is_shared && log->readers[i])) return SQLITE_BUSY;
  for (int i = first; i < first + count; i++) (is_shared ? log->readers : log->writers)[i] += change;
  return SQLITE_OK;
}

static void log_barrier(sqlite3_file *file) {}

static int log_unmap(sqlite3_file *given, int removes) {
  struct log *log = file_of(given)->log, **at = &logs;
  file_of(given)->log = NULL;
  if (!log || --log->users) return SQLITE_OK;
  while (*at != log) at = &(*at)->next;
  *at = log->next;
  for (int i = 0; i < log->regions; i++) free(log->region[i]);
  free(log);
  return SQLITE_OK;
}

static int log_open(struct file *file, const char *name) {
  struct log *log = logs;
  while (log && strcmp(log->name, name)) log = log->next;
  if (!log) {
    if (!(log = calloc(1, sizeof *log + strlen(name) + 1))) return SQLITE_NOMEM;
    strcpy(log->name, name);
    log->next = logs;
    logs = log;
  }
  log->users++;
  file->log = log;
  return SQLITE_OK;
}

#define METHODS file_close, file_read, file_write, file_truncate, file_sync, file_size, file_lock, file_unlock, file_reserved, file_control, file_sector, file_traits
static const sqlite3_io_methods plain = { 1, METHODS }, logged = { 2, METHODS, log_map, log_lock, log_barrier, log_unmap };

static int system_open(sqlite3_vfs *vfs, const char *name, sqlite3_file *given, int flags, int *opened) {
  struct file *file = file_of(given);
  int unused;
  file->base.pMethods = NULL;
  file->log = NULL;
  file->id = host_open(name, flags, opened ? opened : &unused);
  if (file->id < 0) return -file->id;
  if (name && flags & SQLITE_OPEN_MAIN_DB && host_has_log(file->id)) {
    if (log_open(file, name)) {
      host_close(file->id);
      return SQLITE_NOMEM;
    }
    file->base.pMethods = &logged;
  } else file->base.pMethods = &plain;
  return SQLITE_OK;
}

static int system_delete(sqlite3_vfs *vfs, const char *name, int syncs) { return host_remove(name); }
static int system_path(sqlite3_vfs *vfs, const char *name, int size, char *to) { return host_resolve(name, to, size); }
static int system_error(sqlite3_vfs *vfs, int size, char *to) { return 0; }

static int system_access(sqlite3_vfs *vfs, const char *name, int flags, int *is_accessible) {
  *is_accessible = host_access(name, flags);
  return SQLITE_OK;
}

static int system_random(sqlite3_vfs *vfs, int size, char *to) {
  host_random(to, size);
  return size;
}

static int system_sleep(sqlite3_vfs *vfs, int microseconds) {
  host_sleep(microseconds);
  return microseconds;
}

static int system_now(sqlite3_vfs *vfs, sqlite3_int64 *now) {
  static const sqlite3_int64 EPOCH = 24405875 * (sqlite3_int64)8640000;
  *now = EPOCH + (sqlite3_int64)host_now();
  return SQLITE_OK;
}

static int system_day(sqlite3_vfs *vfs, double *day) {
  sqlite3_int64 now;
  system_now(vfs, &now);
  *day = now / 86400000.0;
  return SQLITE_OK;
}

static int local_time(const void *seconds, void *parts) {
  sqlite3_int64 local = *(const time_t *)seconds;
  time_t shifted = local + host_offset(local);
  return !gmtime_r(&shifted, parts);
}

int sqlite3_os_init(void) {
  static sqlite3_vfs vfs = {
    .iVersion = 2, .szOsFile = sizeof(struct file), .mxPathname = LONGEST_PATH, .zName = "client-ide", .xOpen = system_open, .xDelete = system_delete, .xAccess = system_access,
    .xFullPathname = system_path, .xRandomness = system_random, .xSleep = system_sleep, .xCurrentTime = system_day, .xGetLastError = system_error, .xCurrentTimeInt64 = system_now,
  };
  sqlite3_test_control(SQLITE_TESTCTRL_LOCALTIME_FAULT, FROM_JAVASCRIPT, local_time);
  return sqlite3_vfs_register(&vfs, 1);
}

int sqlite3_os_end(void) { return SQLITE_OK; }

enum { CALL, FINAL, VALUE, INVERSE };
#define FUNCTION(context) (int)(size_t)sqlite3_user_data(context)
static void on_call(sqlite3_context *context, int count, sqlite3_value **values) { host_call(FUNCTION(context), CALL, context, count, values); }
static void on_inverse(sqlite3_context *context, int count, sqlite3_value **values) { host_call(FUNCTION(context), INVERSE, context, count, values); }
static void on_final(sqlite3_context *context) { host_call(FUNCTION(context), FINAL, context, 0, NULL); }
static void on_value(sqlite3_context *context) { host_call(FUNCTION(context), VALUE, context, 0, NULL); }
static void on_forget(void *function) { host_forget((int)(size_t)function); }

EXPORT(create_function) int create_function(sqlite3 *database, const char *name, int count, int flags, int function) {
  return sqlite3_create_function_v2(database, name, count, SQLITE_UTF8 | flags, (void *)(size_t)function, on_call, NULL, NULL, on_forget);
}

EXPORT(create_aggregate) int create_aggregate(sqlite3 *database, const char *name, int count, int flags, int function, int is_window) {
  return sqlite3_create_window_function(database, name, count, SQLITE_UTF8 | flags, (void *)(size_t)function, on_call, on_final, is_window ? on_value : NULL, is_window ? on_inverse : NULL, on_forget);
}

struct table {
  sqlite3_vtab base;
  int id, parameters;
};

struct cursor {
  sqlite3_vtab_cursor base;
  int id, is_done;
  sqlite3_int64 row;
};

static int table_connect(sqlite3 *database, void *module, int count, const char *const *names, sqlite3_vtab **made, char **error) {
  struct table *table = calloc(1, sizeof *table);
  if (!table) return SQLITE_NOMEM;
  if (!(table->id = host_connect((int)(size_t)module, database, count, names, &table->parameters))) {
    free(table);
    return SQLITE_ERROR;
  }
  *made = &table->base;
  return SQLITE_OK;
}

static int table_create(sqlite3 *database, void *module, int count, const char *const *names, sqlite3_vtab **made, char **error) {
  return table_connect(database, module, count, names, made, error);
}

static int table_disconnect(sqlite3_vtab *given) {
  host_forget(((struct table *)given)->id);
  free(given);
  return SQLITE_OK;
}

static int table_plan(sqlite3_vtab *given, sqlite3_index_info *plan) {
  struct table *table = (struct table *)given;
  int constraints[32], count = 0;
  memset(constraints, -1, sizeof constraints);
  for (int i = 0; i < plan->nConstraint; i++) {
    int operator = plan->aConstraint[i].op, column = plan->aConstraint[i].iColumn;
    if (operator == SQLITE_INDEX_CONSTRAINT_LIMIT || operator == SQLITE_INDEX_CONSTRAINT_OFFSET || column < 0 || column >= table->parameters) continue;
    if (operator != SQLITE_INDEX_CONSTRAINT_EQ) {
      sqlite3_free(given->zErrMsg);
      given->zErrMsg = host_refusal(table->id, column);
      return SQLITE_ERROR;
    }
    if (!plan->aConstraint[i].usable) return SQLITE_CONSTRAINT;
    if (constraints[column] < 0) constraints[column] = i;
  }
  for (int column = 0; column < table->parameters; column++) {
    if (constraints[column] < 0) continue;
    plan->idxNum |= 1 << column;
    plan->aConstraintUsage[constraints[column]].argvIndex = ++count;
    plan->aConstraintUsage[constraints[column]].omit = 1;
  }
  plan->estimatedCost = plan->estimatedRows = 1000000000 / (count + 1);
  return SQLITE_OK;
}

static int cursor_open(sqlite3_vtab *table, sqlite3_vtab_cursor **made) {
  static int last;
  struct cursor *cursor = calloc(1, sizeof *cursor);
  if (!cursor) return SQLITE_NOMEM;
  cursor->id = -++last;
  *made = &cursor->base;
  return SQLITE_OK;
}

static int cursor_close(sqlite3_vtab_cursor *cursor) {
  host_forget(((struct cursor *)cursor)->id);
  free(cursor);
  return SQLITE_OK;
}

static int cursor_moved(struct cursor *cursor, int count) {
  if (count < 0) return SQLITE_ERROR;
  cursor->is_done = !count;
  cursor->row++;
  return SQLITE_OK;
}

static int cursor_scan(sqlite3_vtab_cursor *given, int parameters, const char *unused, int count, sqlite3_value **values) {
  struct cursor *cursor = (struct cursor *)given;
  cursor->row = 0;
  return cursor_moved(cursor, host_scan(((struct table *)given->pVtab)->id, cursor->id, parameters, values));
}

static int cursor_next(sqlite3_vtab_cursor *cursor) { return cursor_moved((struct cursor *)cursor, host_advance(((struct cursor *)cursor)->id)); }
static int cursor_ends(sqlite3_vtab_cursor *cursor) { return ((struct cursor *)cursor)->is_done; }
static int cursor_column(sqlite3_vtab_cursor *cursor, sqlite3_context *context, int column) { return host_column(((struct cursor *)cursor)->id, context, column); }

static int cursor_row(sqlite3_vtab_cursor *cursor, sqlite3_int64 *row) {
  *row = ((struct cursor *)cursor)->row;
  return SQLITE_OK;
}

#define TABLE \
  .xConnect = table_connect, .xBestIndex = table_plan, .xDisconnect = table_disconnect, .xDestroy = table_disconnect, .xOpen = cursor_open, .xClose = cursor_close, \
  .xFilter = cursor_scan, .xNext = cursor_next, .xEof = cursor_ends, .xColumn = cursor_column, .xRowid = cursor_row
static const sqlite3_module creatable = { .xCreate = table_create, TABLE }, ready_made = { TABLE };

EXPORT(create_module) int create_module(sqlite3 *database, const char *name, int id, int is_ready_made) {
  return sqlite3_create_module_v2(database, name, is_ready_made ? &ready_made : &creatable, (void *)(size_t)id, on_forget);
}

EXPORT(declare_table) int declare_table(sqlite3 *database, const char *sql, int is_direct_only) {
  int status = sqlite3_declare_vtab(database, sql);
  return status || !is_direct_only ? status : sqlite3_vtab_config(database, SQLITE_VTAB_DIRECTONLY);
}

static int on_authorize(void *id, int action, const char *first, const char *second, const char *database, const char *trigger) {
  return host_authorize((int)(size_t)id, action, first, second, database, trigger);
}

EXPORT(set_authorizer) int set_authorizer(sqlite3 *database, int id) { return sqlite3_set_authorizer(database, id ? on_authorize : NULL, (void *)(size_t)id); }

static void on_change(void *id, int kind, const char *database, const char *table, sqlite3_int64 row) { host_changed((int)(size_t)id, kind, database, table, row); }
EXPORT(watch_changes) void watch_changes(sqlite3 *database, int id) { sqlite3_update_hook(database, id ? on_change : NULL, (void *)(size_t)id); }

static int on_table(void *id, const char *table) { return host_chooses((int)(size_t)id, table); }
static int on_conflict(void *id, int kind, sqlite3_changeset_iter *at) { return host_settles((int)(size_t)id, kind); }
EXPORT(apply_changes) int apply_changes(sqlite3 *database, int size, void *changes, int id, int chooses) {
  return sqlite3changeset_apply(database, size, changes, chooses ? on_table : NULL, on_conflict, (void *)(size_t)id);
}

EXPORT(configure) int configure(sqlite3 *database, int option, int value) { return sqlite3_db_config(database, option, value, NULL); }
