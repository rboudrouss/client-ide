#include <unwind.h>

_Unwind_Reason_Code __gxx_wasm_personality_v0(struct _Unwind_Exception *exception);

_Unwind_Reason_Code _Unwind_CallPersonality(struct _Unwind_Exception *exception) {
  return __gxx_wasm_personality_v0(exception);
}
