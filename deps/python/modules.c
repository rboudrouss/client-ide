#include <Python.h>
#include <fcntl.h>
#include <stdbool.h>
#include <string.h>
#include <unistd.h>
#include "module_ssl.h"
#include "module_mmap.h"

#define LINUX_PYTHON "/usr/bin/python3"
#define NATIVE_DIRECTORY "/opt/wasm/bin/"

typedef void (*dl_funcptr)(void);

int execv(const char *path, char *const argv[]);

static const struct _frozen modules[] = {
  { "_ssl", _Py_M___ssl, sizeof _Py_M___ssl, 0 },
  { "mmap", _Py_M__mmap, sizeof _Py_M__mmap, 0 },
  { 0 },
};

static const char *const HARMLESS[] = {
  "os.fwalk", "os.getxattr", "os.listdir", "os.listxattr", "os.putenv", "os.scandir", "os.unsetenv", "os.walk",
  "socket.__new__", "socket.getaddrinfo", "socket.gethostbyaddr", "socket.gethostbyname", "socket.gethostname",
};

static bool has_effects, lacks_extension;

static void start_again_on_linux(void);

static bool starts_with(const char *text, const char *start) {
  return strncmp(text, start, strlen(start)) == 0;
}

static bool is_harmless(const char *event) {
  for (size_t i = 0; i < Py_ARRAY_LENGTH(HARMLESS); i++) if (strcmp(event, HARMLESS[i]) == 0) return true;
  return false;
}

static bool is_cache(PyObject *args) {
  if (!PyTuple_GET_SIZE(args)) return false;
  PyObject *path = PyTuple_GET_ITEM(args, 0);
  const char *text = PyUnicode_Check(path) ? PyUnicode_AsUTF8(path) : NULL;
  if (!text) PyErr_Clear();
  return text && strstr(text, "__pycache__");
}

static bool is_open(PyObject *args) {
  return PyTuple_GET_SIZE(args) && PyLong_Check(PyTuple_GET_ITEM(args, 0));
}

static bool opens_for_reading(PyObject *args) {
  if (PyTuple_GET_SIZE(args) != 3) return false;
  PyObject *flags = PyTuple_GET_ITEM(args, 2);
  return PyLong_Check(flags) && !(PyLong_AsLong(flags) & (O_WRONLY | O_CREAT | O_TRUNC | O_APPEND));
}

static int notice_effects(const char *event, PyObject *args, void *data) {
  if (has_effects) return 0;
  if (lacks_extension && strcmp(event, "sys.excepthook") == 0) start_again_on_linux();
  else if (strcmp(event, "open") == 0) has_effects = !is_open(args) && !opens_for_reading(args) && !is_cache(args);
  else if (starts_with(event, "os.") || starts_with(event, "socket.")) has_effects = !is_harmless(event) && !is_cache(args);
  else has_effects = starts_with(event, "subprocess.") || starts_with(event, "sqlite3.connect") || starts_with(event, "signal.");
  return 0;
}

Py_ssize_t __real__Py_write(int fd, const void *data, size_t count);
Py_ssize_t __wrap__Py_write(int fd, const void *data, size_t count) {
  has_effects |= fd <= STDERR_FILENO;
  return __real__Py_write(fd, data, count);
}

Py_ssize_t __real__Py_read(int fd, void *data, size_t count);
Py_ssize_t __wrap__Py_read(int fd, void *data, size_t count) {
  has_effects |= fd == STDIN_FILENO;
  return __real__Py_read(fd, data, count);
}

static void start_again_on_linux(void) {
  PyObject *arguments = PySys_GetObject("orig_argv"), *executable = PySys_GetObject("executable");
  if (!arguments || !PyList_Check(arguments) || !executable || !PyUnicode_Check(executable)) return;
  Py_ssize_t count = PyList_GET_SIZE(arguments);
  char **argv = PyMem_Calloc(count + 1, sizeof *argv);
  if (!argv) return;
  for (Py_ssize_t i = 0; i < count; i++) {
    PyObject *bytes = PyUnicode_EncodeFSDefault(PyList_GET_ITEM(arguments, i));
    if (!bytes) return PyErr_Clear();
    argv[i] = PyBytes_AS_STRING(bytes);
  }
  const char *started = PyUnicode_AsUTF8(executable);
  if (!started) return PyErr_Clear();
  argv[0] = starts_with(started, NATIVE_DIRECTORY) ? LINUX_PYTHON : (char *)started;
  execv(LINUX_PYTHON, argv);
}

dl_funcptr __real__PyImport_FindSharedFuncptr(const char *prefix, const char *name, const char *path, FILE *file);
dl_funcptr __wrap__PyImport_FindSharedFuncptr(const char *prefix, const char *name, const char *path, FILE *file) {
  lacks_extension = true;
  return __real__PyImport_FindSharedFuncptr(prefix, name, path, file);
}

__attribute__((constructor)) static void prepare(void) {
  PyImport_FrozenModules = modules;
  PySys_AddAuditHook(notice_effects, NULL);
}
