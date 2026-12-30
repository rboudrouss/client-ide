#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define SHARED_LIBRARIES "/opt/wasm/lib/"

typedef void (*library_function)(void);

library_function link_library(const char *name, const char *path, const char *symbol);
void link_missing_libraries(void);
const char *link_problem(void);
extern uintptr_t first_linked_function;
