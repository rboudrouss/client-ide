#include <fenv.h>

static _Thread_local int raised;

int feraiseexcept(int errors) {
  raised |= errors;
  return 0;
}

int feclearexcept(int errors) {
  raised &= ~errors;
  return 0;
}

int fetestexcept(int errors) {
  return raised & errors;
}
