#include <Python.h>
#include <stddef.h>
#include <string.h>
#include <tcl.h>
#include <tk.h>
#include "program.h"

#define NAME(name) { #name, (void *)name, -1, false }
#define FUNCTION(name, parameters) { #name, (void *)name, parameters, false }
#define PROCEDURE(name, parameters) { #name, (void *)name, parameters, true }

static const struct { const char *name; void *address; int parameters; bool is_void; } program[] = {
  NAME(Tcl_AppendResult),
  NAME(Tcl_CreateCommand),
  NAME(Tcl_SetVar),
  NAME(Tcl_SetVar2),
  NAME(Tk_FindPhoto),
  NAME(Tk_PhotoGetImage),
  NAME(Tk_PhotoPutBlock),
  NAME(XCloseDisplay),
  NAME(XOpenDisplay),
  FUNCTION(memmove, 3),
  FUNCTION(memset, 3),
  FUNCTION(strlen, 1),
  PROCEDURE(Py_IncRef, 1),
  PROCEDURE(Py_DecRef, 1),
  FUNCTION(Py_GetVersion, 0),
  FUNCTION(Py_IsInitialized, 0),
  FUNCTION(PyBuffer_IsContiguous, 2),
  PROCEDURE(PyBuffer_Release, 1),
  FUNCTION(PyByteArray_AsString, 1),
  FUNCTION(PyByteArray_FromStringAndSize, 2),
  FUNCTION(PyByteArray_Size, 1),
  FUNCTION(PyBytes_AsString, 1),
  FUNCTION(PyBytes_FromStringAndSize, 2),
  FUNCTION(PyBytes_Size, 1),
  FUNCTION(PyCapsule_GetContext, 1),
  FUNCTION(PyCapsule_GetName, 1),
  FUNCTION(PyCapsule_GetPointer, 2),
  FUNCTION(PyCapsule_IsValid, 2),
  FUNCTION(PyCapsule_New, 3),
  FUNCTION(PyCapsule_SetName, 2),
  FUNCTION(PyCell_Get, 1),
  FUNCTION(PyCell_New, 1),
  FUNCTION(PyCell_Set, 2),
  FUNCTION(PyDict_GetItemString, 2),
  FUNCTION(PyDict_SetItem, 3),
  FUNCTION(PyDict_SetItemString, 3),
  FUNCTION(PyErr_CheckSignals, 0),
  PROCEDURE(PyErr_SetInterrupt, 0),
  FUNCTION(PyGILState_Check, 0),
  FUNCTION(PyGILState_Ensure, 0),
  PROCEDURE(PyGILState_Release, 1),
  FUNCTION(PyInstanceMethod_New, 1),
  FUNCTION(PyList_Append, 2),
  FUNCTION(PyList_SetItem, 3),
  FUNCTION(PyLong_AsVoidPtr, 1),
  FUNCTION(PyLong_FromVoidPtr, 1),
  FUNCTION(PyMemoryView_FromMemory, 3),
  FUNCTION(PyMemoryView_FromObject, 1),
  FUNCTION(PyObject_CallObject, 2),
  FUNCTION(PyObject_CheckBuffer, 1),
  FUNCTION(PyObject_GetAttrString, 2),
  FUNCTION(PyObject_GetBuffer, 3),
  FUNCTION(PyObject_Repr, 1),
  FUNCTION(PyObject_Str, 1),
  FUNCTION(PyRun_SimpleString, 1),
  FUNCTION(PyThreadState_Get, 0),
  FUNCTION(PyThreadState_SetAsyncExc, 2),
  FUNCTION(PyTuple_SetItem, 3),
  PROCEDURE(PyType_Modified, 1),
  FUNCTION(PyUnicode_AsUTF8, 1),
  FUNCTION(PyUnicode_FromString, 1),
  FUNCTION(PyWeakref_NewRef, 2),
};

static char problem[1024];
static bool has_problem;

int parameters_of(const void *function, bool *is_void) {
  for (size_t i = 0; i < Py_ARRAY_LENGTH(program); i++) {
    if (program[i].address != function) continue;
    *is_void = program[i].is_void;
    return program[i].parameters < 0 ? INT_MAX : program[i].parameters;
  }
  return -1;
}

void *dlopen(const char *path, int flags) {
  if (!path || strcmp(path, "libX11.so.6") == 0) return (void *)program;
  snprintf(problem, sizeof problem, "%s is a library for Linux, and this WebAssembly Python cannot load it: use /usr/bin/python3", path);
  has_problem = true;
  require_linux();
  return NULL;
}

void *dlsym(void *restrict library, const char *restrict name) {
  for (size_t i = 0; i < Py_ARRAY_LENGTH(program); i++) if (strcmp(program[i].name, name) == 0) return program[i].address;
  snprintf(problem, sizeof problem, "undefined symbol: %s (more of them are in /usr/bin/python3)", name);
  has_problem = true;
  require_linux();
  return NULL;
}

char *dlerror(void) {
  char *message = has_problem ? problem : NULL;
  has_problem = false;
  return message;
}

int dlclose(void *library) {
  return 0;
}
