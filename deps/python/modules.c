#include <Python.h>
#include <fcntl.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "calls.h"
#include <libraries.h>
#include "module_ssl.h"
#include "module_sysconfigdata.h"
#include "module_mmap.h"
#include "module_readline.h"
#include "module_multiprocessing.h"
#include "module_posixshmem.h"
#include "module_heap.h"
#include "module_context.h"
#include "module_type_aliases.h"
#include "module_arrayprint.h"

#define LINUX_PYTHON "/usr/bin/python3"
#define NATIVE_DIRECTORY "/opt/wasm/bin/"

typedef void (*dl_funcptr)(void);

int execv(const char *path, char *const argv[]);

#define EXTENSION(package, module, name) PyMODINIT_FUNC PyInit_##name(void);
#include "extensions.h"
#undef EXTENSION

static const struct extension {
  const char *package, *module;
  PyObject *(*init)(void);
} extensions[] = {
#define EXTENSION(package, module, name) { package, module, PyInit_##name },
#include "extensions.h"
#undef EXTENSION
};

static const char *const packages[] = {
#define PACKAGE(package) package,
#include "packages.h"
#undef PACKAGE
};

static const struct _frozen modules[] = {
  { "_ssl", _Py_M___ssl, sizeof _Py_M___ssl, 0 },
  { "mmap", _Py_M__mmap, sizeof _Py_M__mmap, 0 },
  { "_multiprocessing", _Py_M___multiprocessing, sizeof _Py_M___multiprocessing, 0 },
  { "_posixshmem", _Py_M___posixshmem, sizeof _Py_M___posixshmem, 0 },
  { "_sysconfigdata__linux_aarch64-linux-musl", _Py_M__sysconfigdata, sizeof _Py_M__sysconfigdata, 0 },
  { "readline", _Py_M__readline, sizeof _Py_M__readline, 0 },
  { "multiprocessing.heap", _Py_M__heap, sizeof _Py_M__heap, 0 },
  { "multiprocessing.context", _Py_M__context, sizeof _Py_M__context, 0 },
  { "numpy._core._type_aliases", _Py_M___type_aliases, sizeof _Py_M___type_aliases, 0 },
  { "numpy._core.arrayprint", _Py_M__arrayprint, sizeof _Py_M__arrayprint, 0 },
  { 0 },
};

static const char *const HARMLESS[] = {
  "os.fwalk", "os.getxattr", "os.listdir", "os.listxattr", "os.putenv", "os.scandir", "os.unsetenv", "os.walk",
  "socket.__new__", "socket.getaddrinfo", "socket.gethostbyaddr", "socket.gethostbyname", "socket.gethostname",
};

static bool has_effects, lacks_extension;
static char first_lacking[PATH_MAX];

static void start_again_on_linux(void);

const char included_library[] = "libX11";
_Thread_local bool _PyWasi_IsCallImpossible;

void require_linux(void) {
  lacks_extension = true;
}

void report_impossible_call(void) {
  _PyWasi_IsCallImpossible = true;
}

static bool starts_with(const char *text, const char *start) {
  return strncmp(text, start, strlen(start)) == 0;
}

static bool is_harmless(const char *event) {
  for (size_t i = 0; i < Py_ARRAY_LENGTH(HARMLESS); i++) if (strcmp(event, HARMLESS[i]) == 0) return true;
  return false;
}

static bool is_private(PyObject *args) {
  if (!PyTuple_GET_SIZE(args)) return false;
  PyObject *path = PyTuple_GET_ITEM(args, 0);
  const char *text = PyUnicode_Check(path) ? PyUnicode_AsUTF8(path) : NULL;
  if (!text) PyErr_Clear();
  return text && (strstr(text, "__pycache__") || starts_with(text, "/dev/shm/"));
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
  else if (strcmp(event, "open") == 0) has_effects = !is_open(args) && !opens_for_reading(args) && !is_private(args);
  else if (starts_with(event, "os.") || starts_with(event, "socket.")) has_effects = !is_harmless(event) && !is_private(args);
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

static const char STOP_RESOURCE_TRACKER[] =
  "import os, signal, sys\n"
  "module = sys.modules.get('multiprocessing.resource_tracker')\n"
  "if module and module._resource_tracker._pid: os.kill(module._resource_tracker._pid, signal.SIGKILL)\n";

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
  PyRun_SimpleString(STOP_RESOURCE_TRACKER);
  if (*first_lacking && isatty(STDERR_FILENO)) dprintf(STDERR_FILENO, "\033[2m%s is compiled for Linux only, so this program is emulated: \"compile-extensions %s\" makes it native.\033[0m\n", first_lacking, first_lacking);
  execv(LINUX_PYTHON, argv);
}

#define PYTHON_VERSION Py_STRINGIFY(PY_MAJOR_VERSION) "." Py_STRINGIFY(PY_MINOR_VERSION)

static bool is_installed(const char *package, const char *path, size_t directory) {
  static const char *const formats[] = {"%.*s%s.dist-info", "%.*s%s.egg-info", "%.*s%s-py" PYTHON_VERSION ".egg-info"};
  char information[PATH_MAX];
  struct stat status;
  for (size_t i = 0; i < Py_ARRAY_LENGTH(formats); i++) {
    snprintf(information, sizeof information, formats[i], (int)directory, path, package);
    if (stat(information, &status) == 0) return true;
  }
  return false;
}

static dl_funcptr find_extension(const char *path) {
  const char *dot = strchr(strrchr(path, '/') ? strrchr(path, '/') : path, '.');
  if (!dot) return NULL;
  for (size_t i = 0; i < Py_ARRAY_LENGTH(extensions); i++) {
    size_t length = strlen(extensions[i].module);
    const char *start = dot - length;
    if (start < path || strncmp(start, extensions[i].module, length) != 0 || (start > path && start[-1] != '/')) continue;
    if (is_installed(extensions[i].package, path, start - path)) return (dl_funcptr)extensions[i].init;
  }
  return NULL;
}

static bool is_webassembly(const char *path) {
  char magic[4];
  int file = open(path, O_RDONLY);
  if (file < 0) return false;
  bool is_module = read(file, magic, sizeof magic) == sizeof magic && memcmp(magic, "\0asm", sizeof magic) == 0;
  close(file);
  return is_module;
}

static dl_funcptr find_library(const char *name, const char *path) {
  const char *file = strrchr(path, '/'), *dot = strchr(file ? file : path, '.');
  if (!file || !dot) return NULL;
  char symbol[NAME_MAX], library[PATH_MAX];
  snprintf(symbol, sizeof symbol, "PyInit_%s", name);
  snprintf(library, sizeof library, "%.*s.wasm32.so", (int)(dot - path), path);
  if (is_webassembly(library)) return link_extension(path, library, symbol);
  if (is_webassembly(path)) return link_extension(path, path, symbol);
  for (const char *start = file; start; start = start > path ? memrchr(path, '/', start - path) : NULL) {
    for (size_t i = 0; i < Py_ARRAY_LENGTH(packages); i++) {
      snprintf(library, sizeof library, SHARED_LIBRARIES "%s%.*s.so", packages[i], (int)(dot - start), start);
      if (access(library, R_OK) == 0 && is_installed(packages[i], path, start + 1 - path)) return link_extension(path, library, symbol);
    }
  }
  return NULL;
}

static void note_lacking(const char *path) {
  const char *packages = strstr(path, "-packages/");
  if (!packages) return;
  packages += strlen("-packages/");
  snprintf(first_lacking, sizeof first_lacking, "%.*s", (int)strcspn(packages, "/."), packages);
}

dl_funcptr __real__PyImport_FindSharedFuncptr(const char *prefix, const char *name, const char *path, FILE *file);
dl_funcptr __wrap__PyImport_FindSharedFuncptr(const char *prefix, const char *name, const char *path, FILE *file) {
  dl_funcptr extension = find_extension(path);
  if (!extension) extension = find_library(name, path);
  if (extension) return extension;
  if (!lacks_extension) note_lacking(path);
  lacks_extension = true;
  return __real__PyImport_FindSharedFuncptr(prefix, name, path, file);
}

PyMODINIT_FUNC PyInit__ctypes(void);
PyMODINIT_FUNC PyInit__tkinter(void);

__attribute__((constructor)) static void prepare(void) {
  PyImport_FrozenModules = modules;
  PyImport_AppendInittab("_ctypes", PyInit__ctypes);
  PyImport_AppendInittab("_tkinter", PyInit__tkinter);
  PySys_AddAuditHook(notice_effects, NULL);
}
