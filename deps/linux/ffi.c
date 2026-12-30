#include <alloca.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "ffi.h"
#include "libraries.h"

#define ENTRIES_RESERVED 64
#define MAX_ALIGNMENT 16
#define ALIGNED(value, alignment) (((value) + (alignment) - 1) / (alignment) * (alignment))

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

typedef void (*foreign_call)(void *result, void **arguments);

__attribute__((import_module("client-ide"), import_name("reserve_entries")))
unsigned reserve_entries(unsigned first, unsigned count);
__attribute__((import_module("client-ide.functions"), import_name("compile_call")))
bool compile_call(unsigned entry, void (*function)(void), const char *signature);
__attribute__((import_module("client-ide"), import_name("count_parameters")))
unsigned count_parameters(void (*function)(void));
__attribute__((import_module("client-ide.functions"), import_name("compile_callback")))
void compile_callback(unsigned entry, const char *signature, const ffi_closure *closure);

enum { VOID = 'v', STRUCTURE = 'p', LONG_DOUBLE = 'q', RESULT_ADDRESS = 's' };

static const char letters[] = {
  [FFI_TYPE_VOID] = VOID, [FFI_TYPE_INT] = 'i', [FFI_TYPE_FLOAT] = 'f', [FFI_TYPE_DOUBLE] = 'd', [FFI_TYPE_LONGDOUBLE] = LONG_DOUBLE,
  [FFI_TYPE_UINT8] = 'B', [FFI_TYPE_SINT8] = 'b', [FFI_TYPE_UINT16] = 'H', [FFI_TYPE_SINT16] = 'h', [FFI_TYPE_UINT32] = 'i',
  [FFI_TYPE_SINT32] = 'i', [FFI_TYPE_UINT64] = 'l', [FFI_TYPE_SINT64] = 'l', [FFI_TYPE_STRUCT] = STRUCTURE, [FFI_TYPE_POINTER] = 'i',
  [FFI_TYPE_COMPLEX] = STRUCTURE,
};

struct reserved_entries {
  unsigned first;
  struct addition addition;
};

static void reserve_again(struct addition *addition) {
  struct reserved_entries *reserved = (struct reserved_entries *)((char *)addition - offsetof(struct reserved_entries, addition));
  reserve_entries(reserved->first, ENTRIES_RESERVED);
}

static unsigned new_entry(void) {
  static struct reserved_entries *last;
  static unsigned used = ENTRIES_RESERVED;
  if (used == ENTRIES_RESERVED) {
    struct reserved_entries *reserved = calloc(1, sizeof *reserved);
    if (!reserved) return 0;
    reserved->first = reserve_entries(0, ENTRIES_RESERVED);
    reserved->addition.repeat = reserve_again;
    record_addition(&reserved->addition);
    last = reserved;
    used = 0;
  }
  return last->first + used++;
}

static const ffi_type *without_wrapping(const ffi_type *type) {
  while (type->type == FFI_TYPE_STRUCT && type->elements && type->elements[0] && !type->elements[1] && type->elements[0]->size == type->size) type = type->elements[0];
  return type;
}

static char letter_of(const ffi_type *type) {
  return letters[without_wrapping(type)->type];
}

static bool is_returned_in_memory(const ffi_type *type) {
  char letter = letter_of(type);
  return letter == STRUCTURE || letter == LONG_DOUBLE;
}

static bool is_variadic(const ffi_cif *interface) {
  return interface->fixed != UINT32_MAX;
}

static unsigned fixed_count(const ffi_cif *interface) {
  return is_variadic(interface) ? interface->fixed : interface->nargs;
}

#define SIGNATURE_SIZE(interface) ((interface)->nargs + 4)

static void describe(const ffi_cif *interface, char *signature) {
  bool in_memory = is_returned_in_memory(interface->rtype);
  *signature++ = in_memory ? VOID : letter_of(interface->rtype);
  if (in_memory) *signature++ = RESULT_ADDRESS;
  for (unsigned i = 0; i < fixed_count(interface); i++) *signature++ = letter_of(interface->arg_types[i]);
  if (is_variadic(interface)) *signature++ = STRUCTURE;
  *signature = 0;
}

static void complete(ffi_type *type) {
  if (type->type != FFI_TYPE_STRUCT || type->size || !type->elements) return;
  type->alignment = 1;
  for (ffi_type **element = type->elements; *element; element++) {
    complete(*element);
    if ((*element)->alignment > type->alignment) type->alignment = (*element)->alignment;
    type->size = ALIGNED(type->size, (*element)->alignment) + (*element)->size;
  }
  type->size = ALIGNED(type->size, type->alignment);
}

ffi_status ffi_prep_cif_var(ffi_cif *interface, ffi_abi abi, unsigned fixed, unsigned count, ffi_type *result, ffi_type **types) {
  if (abi != FFI_SYSV) return FFI_BAD_ABI;
  *interface = (ffi_cif){ .abi = abi, .nargs = count, .arg_types = types, .rtype = result, .fixed = fixed };
  complete(result);
  for (unsigned i = 0; i < count; i++) complete(types[i]);
  return FFI_OK;
}

ffi_status ffi_prep_cif(ffi_cif *interface, ffi_abi abi, unsigned count, ffi_type *result, ffi_type **types) {
  return ffi_prep_cif_var(interface, abi, UINT32_MAX, count, result, types);
}

ffi_status ffi_get_struct_offsets(ffi_abi abi, ffi_type *structure, size_t *offsets) {
  if (abi != FFI_SYSV) return FFI_BAD_ABI;
  if (structure->type != FFI_TYPE_STRUCT) return FFI_BAD_TYPEDEF;
  structure->size = 0;
  complete(structure);
  size_t end = 0;
  for (ffi_type **element = structure->elements; *element; element++) {
    *offsets = ALIGNED(end, (*element)->alignment);
    end = *offsets++ + (*element)->size;
  }
  return FFI_OK;
}

struct compiled_call {
  void (*function)(void);
  char *signature;
  unsigned number, entry;
  struct compiled_call *next;
};

#define BUCKETS 256

static unsigned bucket_of(void (*function)(void), const char *signature) {
  unsigned hash = (uintptr_t)function;
  while (*signature) hash = hash * 31 + *signature++;
  return hash % BUCKETS;
}

static struct compiled_call *find_call(void (*function)(void), const char *signature) {
  static struct compiled_call *calls[BUCKETS];
  static unsigned count;
  struct compiled_call **bucket = &calls[bucket_of(function, signature)], *call = *bucket;
  while (call && (call->function != function || strcmp(call->signature, signature))) call = call->next;
  if (call) return call;
  if (!(call = malloc(sizeof *call))) return NULL;
  *call = (struct compiled_call){ function, strdup(signature), count++, new_entry(), *bucket };
  return *bucket = call;
}

static bool is_compiled_here(unsigned number, bool **compiled) {
  static _Thread_local bool *here;
  static _Thread_local unsigned size;
  if (number >= size) {
    unsigned wanted = (number + 1) * 2;
    bool *larger = realloc(here, wanted);
    if (!larger) abort();
    memset(larger + size, false, wanted - size);
    here = larger;
    size = wanted;
  }
  *compiled = &here[number];
  return here[number];
}

__attribute__((weak)) void report_impossible_call(void) {
  fputs("a function was called with arguments that it does not have\n", stderr);
  abort();
}

static foreign_call prepare_call(void (*function)(void), const char *signature) {
  lock_additions();
  struct compiled_call *call = find_call(function, signature);
  unlock_additions();
  if (!call) abort();
  bool *compiled;
  if (!is_compiled_here(call->number, &compiled)) *compiled = compile_call(call->entry, function, signature);
  return *compiled ? (foreign_call)(uintptr_t)call->entry : NULL;
}

static size_t rest_size(const ffi_cif *interface) {
  size_t size = 0;
  for (unsigned i = interface->fixed; i < interface->nargs; i++) size += 2 * MAX_ALIGNMENT;
  return size;
}

static void write_rest(const ffi_cif *interface, void **arguments, char *rest) {
  for (unsigned i = interface->fixed; i < interface->nargs; i++) {
    const ffi_type *type = without_wrapping(interface->arg_types[i]);
    bool is_structure = letter_of(type) == STRUCTURE;
    size_t alignment = is_structure ? sizeof(void *) : type->alignment, size = is_structure ? sizeof(void *) : type->size;
    rest = (char *)ALIGNED((uintptr_t)rest, alignment < sizeof(int) ? sizeof(int) : alignment);
    if (is_structure) *(void **)rest = arguments[i];
    else if (size < sizeof(int)) {
      int value = 0;
      switch (type->type) {
        case FFI_TYPE_UINT8: value = *(uint8_t *)arguments[i]; break;
        case FFI_TYPE_SINT8: value = *(int8_t *)arguments[i]; break;
        case FFI_TYPE_UINT16: value = *(uint16_t *)arguments[i]; break;
        case FFI_TYPE_SINT16: value = *(int16_t *)arguments[i]; break;
      }
      *(int *)rest = value;
    } else memcpy(rest, arguments[i], size);
    rest += size < sizeof(int) ? sizeof(int) : size;
  }
}

void ffi_call(ffi_cif *interface, void (*function)(void), void *result, void **arguments) {
  char *signature = alloca(SIGNATURE_SIZE(interface));
  describe(interface, signature);
  unsigned fixed = fixed_count(interface);
  void **values = alloca((fixed + 1) * sizeof *values);
  for (unsigned i = 0; i < fixed; i++) {
    values[i] = arguments[i];
    if (letter_of(interface->arg_types[i]) != STRUCTURE) continue;
    size_t size = interface->arg_types[i]->size;
    values[i] = (void *)ALIGNED((uintptr_t)alloca(size + MAX_ALIGNMENT), MAX_ALIGNMENT);
    memcpy(values[i], arguments[i], size);
  }
  if (is_variadic(interface)) {
    values[fixed] = (void *)ALIGNED((uintptr_t)alloca(rest_size(interface) + MAX_ALIGNMENT), MAX_ALIGNMENT);
    write_rest(interface, arguments, values[fixed]);
  }
  foreign_call call = prepare_call(function, signature);
  if (!call) {
    unsigned parameters = count_parameters(function) - is_returned_in_memory(interface->rtype);
    if (is_variadic(interface) || !parameters || parameters > interface->nargs + 1) return report_impossible_call();
    ffi_cif variadic = *interface;
    variadic.fixed = parameters - 1;
    return ffi_call(&variadic, function, result, arguments);
  }
  const ffi_type *type = interface->rtype;
  if (result && (type->type != FFI_TYPE_STRUCT || is_returned_in_memory(type))) return call(result, values);
  size_t size = is_returned_in_memory(type) ? type->size : sizeof(uint64_t);
  void *ignored = (void *)ALIGNED((uintptr_t)alloca(size + MAX_ALIGNMENT), MAX_ALIGNMENT);
  call(ignored, values);
  if (result) memcpy(result, ignored, type->size);
}

struct callback {
  ffi_closure closure;
  char *signature;
  struct callback *next_free;
};

struct prepared_callback {
  struct callback *callback;
  char *signature;
  struct addition addition;
};

static struct callback *free_callbacks;

static void compile_again(struct addition *addition) {
  struct prepared_callback *prepared = (struct prepared_callback *)((char *)addition - offsetof(struct prepared_callback, addition));
  compile_callback(prepared->callback->closure.entry, prepared->signature, &prepared->callback->closure);
}

void *ffi_closure_alloc(size_t size, void **code) {
  lock_additions();
  struct callback *callback = free_callbacks;
  if (callback) free_callbacks = callback->next_free;
  else if ((callback = calloc(1, sizeof *callback))) callback->closure.entry = new_entry();
  unlock_additions();
  if (callback) *code = (void *)(uintptr_t)callback->closure.entry;
  return callback;
}

void ffi_closure_free(void *closure) {
  struct callback *callback = closure;
  lock_additions();
  callback->next_free = free_callbacks;
  free_callbacks = callback;
  unlock_additions();
}

ffi_status ffi_prep_closure_loc(ffi_closure *closure, ffi_cif *interface, void (*function)(ffi_cif *, void *, void **, void *), void *data, void *code) {
  struct callback *callback = (struct callback *)closure;
  closure->function = function;
  closure->interface = interface;
  closure->data = data;
  char *signature = alloca(SIGNATURE_SIZE(interface));
  describe(interface, signature);
  if (callback->signature && !strcmp(callback->signature, signature)) return FFI_OK;
  struct prepared_callback *prepared = calloc(1, sizeof *prepared);
  if (!prepared) return FFI_BAD_ABI;
  prepared->callback = callback;
  callback->signature = prepared->signature = strdup(signature);
  prepared->addition.repeat = compile_again;
  lock_additions();
  compile_again(&prepared->addition);
  record_addition(&prepared->addition);
  unlock_additions();
  return FFI_OK;
}
