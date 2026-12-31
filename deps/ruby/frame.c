__attribute__((used)) void uses_the_stack_pointer(void) { *(volatile char *)__builtin_alloca(16) = 0; }
