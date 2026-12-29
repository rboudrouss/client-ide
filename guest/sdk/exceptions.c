#include <stdint.h>
#include <unwind.h>

struct landing_pad {
  uintptr_t index, lsda, selector;
};

_Thread_local struct landing_pad __wasm_lpad_context;

struct landing_pad *_Unwind_GetWasmLPadContext(void);
_Unwind_Reason_Code __gxx_wasm_personality_v0(struct _Unwind_Exception *exception);

_Unwind_Reason_Code _Unwind_CallPersonality(struct _Unwind_Exception *exception) {
  struct landing_pad *shared = _Unwind_GetWasmLPadContext();
  *shared = __wasm_lpad_context;
  _Unwind_Reason_Code code = __gxx_wasm_personality_v0(exception);
  __wasm_lpad_context = *shared;
  return code;
}
