#include <cstdio>
#include <cstdlib>
#include <cxxabi.h>
#include <exception>
#include <typeinfo>

extern "C" int __real___main_void();

[[noreturn]] static void explain() {
  const std::type_info *type = abi::__cxa_current_exception_type();
  if (!type) {
    std::fputs("terminate called without an active exception\n", stderr);
    std::abort();
  }
  int status;
  const char *name = abi::__cxa_demangle(type->name(), nullptr, nullptr, &status);
  std::fprintf(stderr, "terminate called after throwing an instance of '%s'\n", name ? name : type->name());
  try {
    throw;
  } catch (const std::exception &exception) {
    std::fprintf(stderr, "  what():  %s\n", exception.what());
  } catch (...) {
  }
  std::abort();
}

extern "C" int __wrap___main_void() {
  std::set_terminate(explain);
  try {
    return __real___main_void();
  } catch (...) {
    explain();
  }
}
