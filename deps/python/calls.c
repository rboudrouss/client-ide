#include <Python.h>
#include "calls.h"

__attribute__((import_module("client-ide"), import_name("count_parameters")))
int count_parameters(PyCFunctionWithKeywords function);

uintptr_t _PyWasi_FirstLinkedFunction = UINTPTR_MAX;

PyObject *_PyWasi_TrampolineCall(PyCFunctionWithKeywords function, PyObject *self, PyObject *args, PyObject *keywords) {
  static signed char *counts;
  static size_t known;
  size_t index = (uintptr_t)function - _PyWasi_FirstLinkedFunction;
  if (index >= known) {
    size_t wanted = (index + 1) * 2;
    signed char *larger = realloc(counts, wanted);
    if (!larger) return PyErr_NoMemory();
    memset(larger + known, -1, wanted - known);
    counts = larger;
    known = wanted;
  }
  if (counts[index] < 0) counts[index] = count_parameters(function);
  switch (counts[index]) {
    case 0: return ((PyObject *(*)(void))function)();
    case 1: return ((PyObject *(*)(PyObject *))function)(self);
    case 2: return ((PyObject *(*)(PyObject *, PyObject *))function)(self, args);
    default: return function(self, args, keywords);
  }
}

library_function link_extension(const char *path, const char *library, const char *symbol) {
  library_function function = link_library(path, library, symbol);
  _PyWasi_FirstLinkedFunction = first_linked_function;
  return function;
}
