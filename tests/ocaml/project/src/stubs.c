#include <caml/mlvalues.h>

value calculator_multiply(value left, value right) {
  return Val_long(Long_val(left) * Long_val(right));
}
