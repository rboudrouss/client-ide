#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define SHARED_LIBRARIES "/opt/wasm/lib/"

typedef void (*library_function)(void);

/* What was added to the table of functions, which every thread repeats in its own. */
struct addition {
  void (*repeat)(struct addition *addition);
  struct addition *_Atomic next;
};

void lock_additions(void);
void unlock_additions(void);
void record_addition(struct addition *addition);

library_function link_library(const char *name, const char *path, const char *symbol);
void link_missing_libraries(void);
const char *link_problem(void);

/* Programs may define these otherwise. */
extern const char included_library[];
void require_linux(void);
void report_impossible_call(void);
extern uintptr_t first_linked_function;
