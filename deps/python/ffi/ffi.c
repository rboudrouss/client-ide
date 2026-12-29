#include <stdlib.h>
#include <string.h>
#include "ffi.h"
#include "../program.h"

#define TYPE(name, c_type, kind) ffi_type ffi_type_##name = { sizeof(c_type), _Alignof(c_type), FFI_TYPE_##kind, NULL }
ffi_type ffi_type_void = { 1, 1, FFI_TYPE_VOID, NULL };
TYPE(uint8, uint8_t, UINT8);
TYPE(sint8, int8_t, SINT8);
TYPE(uint16, uint16_t, UINT16);
TYPE(sint16, int16_t, SINT16);
TYPE(uint32, uint32_t, UINT32);
TYPE(sint32, int32_t, SINT32);
TYPE(uint64, uint64_t, UINT64);
TYPE(sint64, int64_t, SINT64);
TYPE(float, float, FLOAT);
TYPE(double, double, DOUBLE);
TYPE(longdouble, long double, LONGDOUBLE);
TYPE(pointer, void *, POINTER);

ffi_status ffi_prep_cif(ffi_cif *cif, ffi_abi abi, unsigned nargs, ffi_type *rtype, ffi_type **atypes) {
  *cif = (ffi_cif){ nargs, atypes, rtype, false };
  return FFI_OK;
}

static bool read_word(const ffi_type *type, const void *value, int32_t *word) {
  switch (type->type) {
    case FFI_TYPE_UINT8: *word = *(const uint8_t *)value; return true;
    case FFI_TYPE_SINT8: *word = *(const int8_t *)value; return true;
    case FFI_TYPE_UINT16: *word = *(const uint16_t *)value; return true;
    case FFI_TYPE_SINT16: *word = *(const int16_t *)value; return true;
    case FFI_TYPE_UINT32: case FFI_TYPE_SINT32: case FFI_TYPE_POINTER: *word = *(const int32_t *)value; return true;
    default: return false;
  }
}

#define CALLS(type) \
  switch (cif->nargs) { \
    case 0: CALL(type, (void), ()); \
    case 1: CALL(type, (int), (a[0])); \
    case 2: CALL(type, (int, int), (a[0], a[1])); \
    case 3: CALL(type, (int, int, int), (a[0], a[1], a[2])); \
    case 4: CALL(type, (int, int, int, int), (a[0], a[1], a[2], a[3])); \
    case 5: CALL(type, (int, int, int, int, int), (a[0], a[1], a[2], a[3], a[4])); \
    case 6: CALL(type, (int, int, int, int, int, int), (a[0], a[1], a[2], a[3], a[4], a[5])); \
  }

void ffi_call(ffi_cif *cif, void *function, void *result, void **arguments) {
  int32_t a[6], word = 0;
  bool is_void = cif->rtype->type == FFI_TYPE_VOID;
  int parameters = parameters_of(function, &is_void);
  if (cif->nargs > sizeof a / sizeof *a || (parameters >= 0 && cif->nargs != (unsigned)parameters)) return;
  if (cif->rtype->type != FFI_TYPE_VOID && !read_word(cif->rtype, &(uint64_t){ 0 }, &word)) return;
  for (unsigned i = 0; i < cif->nargs; i++) if (!read_word(cif->arg_types[i], arguments[i], &a[i])) return;
  cif->is_callable = true;
  if (is_void) {
#define CALL(type, parameters, values) ((type (*) parameters)function) values; break
    CALLS(void)
#undef CALL
  } else {
#define CALL(type, parameters, values) word = ((type (*) parameters)function) values; break
    CALLS(int)
#undef CALL
  }
  if (cif->rtype->type != FFI_TYPE_VOID) *(ffi_arg *)result = word;
}

void *ffi_closure_alloc(size_t size, void **code) {
  return *code = malloc(size);
}

void ffi_closure_free(void *closure) {
  free(closure);
}

ffi_status ffi_prep_closure_loc(ffi_closure *closure, ffi_cif *cif, void (*function)(ffi_cif *, void *, void **, void *), void *data, void *code) {
  require_linux();
  return FFI_BAD_ABI;
}
