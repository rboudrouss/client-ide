#define ABSENT(target)                          \
  void LLVMInitialize##target##TargetInfo() {}  \
  void LLVMInitialize##target##Target() {}      \
  void LLVMInitialize##target##TargetMC() {}    \
  void LLVMInitialize##target##AsmPrinter() {}  \
  void LLVMInitialize##target##AsmParser() {}

ABSENT(AMDGPU)
ABSENT(BPF)
ABSENT(Hexagon)
ABSENT(Lanai)
ABSENT(LoongArch)
ABSENT(Mips)
ABSENT(MSP430)
ABSENT(NVPTX)
ABSENT(PowerPC)
ABSENT(Sparc)
ABSENT(SPIRV)
ABSENT(SystemZ)
ABSENT(VE)
ABSENT(XCore)
