#pragma once
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define FFI_CLOSURES 1
#define FFI_GO_CLOSURES 0
#define FFI_NATIVE_RAW_API 0
#define FFI_NO_RAW_API 1
#define FFI_SIZEOF_ARG 4
#define FFI_SIZEOF_JAVA_RAW 4
#define FFI_TRAMPOLINE_SIZE 16

#define FFI_TYPE_VOID 0
#define FFI_TYPE_INT 1
#define FFI_TYPE_FLOAT 2
#define FFI_TYPE_DOUBLE 3
#define FFI_TYPE_LONGDOUBLE 4
#define FFI_TYPE_UINT8 5
#define FFI_TYPE_SINT8 6
#define FFI_TYPE_UINT16 7
#define FFI_TYPE_SINT16 8
#define FFI_TYPE_UINT32 9
#define FFI_TYPE_SINT32 10
#define FFI_TYPE_UINT64 11
#define FFI_TYPE_SINT64 12
#define FFI_TYPE_STRUCT 13
#define FFI_TYPE_POINTER 14
#define FFI_TYPE_COMPLEX 15
#define FFI_TYPE_LAST FFI_TYPE_COMPLEX

typedef struct _ffi_type {
  size_t size;
  unsigned short alignment, type;
  struct _ffi_type **elements;
} ffi_type;

typedef enum { FFI_OK, FFI_BAD_TYPEDEF, FFI_BAD_ABI, FFI_BAD_ARGTYPE } ffi_status;
typedef enum { FFI_FIRST_ABI, FFI_SYSV, FFI_LAST_ABI, FFI_DEFAULT_ABI = FFI_SYSV } ffi_abi;
typedef unsigned long ffi_arg;
typedef long ffi_sarg;

typedef struct {
  ffi_abi abi;
  unsigned nargs;
  ffi_type **arg_types, *rtype;
  unsigned bytes, flags, fixed;
} ffi_cif;

typedef struct {
  void (*function)(ffi_cif *interface, void *result, void **arguments, void *data);
  ffi_cif *interface;
  void *data;
  unsigned entry;
} ffi_closure;

extern ffi_type ffi_type_void, ffi_type_uint8, ffi_type_sint8, ffi_type_uint16, ffi_type_sint16, ffi_type_uint32, ffi_type_sint32,
  ffi_type_uint64, ffi_type_sint64, ffi_type_float, ffi_type_double, ffi_type_longdouble, ffi_type_pointer;

#define ffi_type_uchar ffi_type_uint8
#define ffi_type_schar ffi_type_sint8
#define ffi_type_ushort ffi_type_uint16
#define ffi_type_sshort ffi_type_sint16
#define ffi_type_uint ffi_type_uint32
#define ffi_type_sint ffi_type_sint32
#define ffi_type_ulong ffi_type_uint32
#define ffi_type_slong ffi_type_sint32

#define FFI_FN(function) ((void (*)(void))(function))

ffi_status ffi_prep_cif(ffi_cif *interface, ffi_abi abi, unsigned count, ffi_type *result, ffi_type **types);
ffi_status ffi_prep_cif_var(ffi_cif *interface, ffi_abi abi, unsigned fixed, unsigned count, ffi_type *result, ffi_type **types);
void ffi_call(ffi_cif *interface, void (*function)(void), void *result, void **arguments);
void *ffi_closure_alloc(size_t size, void **code);
void ffi_closure_free(void *closure);
ffi_status ffi_prep_closure_loc(ffi_closure *closure, ffi_cif *interface, void (*function)(ffi_cif *, void *, void **, void *), void *data, void *code);
#define ffi_prep_closure(closure, interface, function, data) ffi_prep_closure_loc(closure, interface, function, data, (void *)(uintptr_t)(closure)->entry)
ffi_status ffi_get_struct_offsets(ffi_abi abi, ffi_type *structure, size_t *offsets);

#ifdef __cplusplus
}
#endif
