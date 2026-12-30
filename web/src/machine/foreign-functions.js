const [I32, I64, F32, F64] = [0x7f, 0x7e, 0x7d, 0x7c];
const [VOID, STRUCTURE, LONG_DOUBLE, RESULT_ADDRESS] = ['v', 'p', 'q', 's'];
const NUMBERS = {
  b: { type: I32, load: 0x2c, store: 0x36 },
  B: { type: I32, load: 0x2d, store: 0x36 },
  h: { type: I32, load: 0x2e, store: 0x36 },
  H: { type: I32, load: 0x2f, store: 0x36 },
  i: { type: I32, load: 0x28, store: 0x36 },
  l: { type: I64, load: 0x29, store: 0x37 },
  f: { type: F32, load: 0x2a, store: 0x38 },
  d: { type: F64, load: 0x2b, store: 0x39 },
};
const OTHER_RESULTS = [VOID, 'i', 'l', 'f', 'd'];
const [CALL, CALL_INDIRECT, DROP, LOCAL_GET, LOCAL_SET, GLOBAL_GET, GLOBAL_SET, I32_CONST, I32_ADD, I32_SUB, I32_LOAD, I32_STORE, END] = [
  0x10, 0x11, 0x1a, 0x20, 0x21, 0x23, 0x24, 0x41, 0x6a, 0x6b, 0x28, 0x36, 0x0b,
];
const [TYPES, IMPORTS, FUNCTIONS, EXPORTS, CODE] = [1, 2, 3, 7, 10];
const [FUNCTION, TABLE, MEMORY, GLOBAL] = [0, 1, 2, 3];
const SHARED_MEMORY = [MEMORY, 3, 1, 0x80, 0x80, 4];
const ANY_TABLE = [TABLE, 0x70, 0, 0];
const MUTABLE_NUMBER = [GLOBAL, I32, 1];
const HEADER = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];

const [HANDLER, INTERFACE, DATA] = [0, 4, 8];
const SLOT = 8;
const RESULT = 16;

function number(value) {
  const bytes = [];
  for (let rest = value; ; ) {
    const low = rest & 0x7f;
    rest >>>= 7;
    bytes.push(rest ? low | 0x80 : low);
    if (!rest) return bytes;
  }
}

function constant(value) {
  const bytes = [I32_CONST];
  for (let rest = value | 0; ; ) {
    const low = rest & 0x7f;
    rest >>= 7;
    const isLast = rest === (low & 0x40 ? -1 : 0);
    bytes.push(isLast ? low : low | 0x80);
    if (isLast) return bytes;
  }
}

const counted = (items) => [...number(items.length), ...items.flat()];
const section = (id, items) => {
  const content = counted(items);
  return [id, ...number(content.length), ...content];
};
const text = (value) => counted([...value].map((letter) => letter.charCodeAt(0)));
const access = (instruction, offset) => [instruction, 0, ...number(offset)];
const isStored = (letter) => letter in NUMBERS;
const resultsOf = (letter) => (letter === VOID ? [] : [NUMBERS[letter].type]);
const typesOf = (letter) => (letter === LONG_DOUBLE ? [I64, I64] : [NUMBERS[letter]?.type ?? I32]);
const functionType = (parameters, results) => [0x60, ...counted(parameters), ...counted(results)];

function assemble(types, imports, locals, body) {
  const code = [...counted(locals.map((type) => [1, type])), ...body, END];
  return new Uint8Array([
    ...HEADER,
    ...section(TYPES, types),
    ...section(IMPORTS, imports.map(([name, ...description]) => [...text('e'), ...text(name), ...description])),
    ...section(FUNCTIONS, [[0]]),
    ...section(EXPORTS, [[...text('f'), FUNCTION, imports.filter(([, kind]) => kind === FUNCTION).length]]),
    ...section(CODE, [[...number(code.length), ...code]]),
  ]);
}

const instantiate = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), { e: imports }).exports.f;

function callWith(result, actual, parameters) {
  const body = [];
  if (isStored(result)) body.push(LOCAL_GET, 0);
  let position = 0;
  for (const letter of parameters) {
    if (letter === RESULT_ADDRESS) {
      body.push(LOCAL_GET, 0);
      continue;
    }
    const address = [LOCAL_GET, 1, ...access(I32_LOAD, 4 * position++)];
    body.push(...address);
    if (letter === LONG_DOUBLE) body.push(...access(NUMBERS.l.load, 0), ...address, ...access(NUMBERS.l.load, 8));
    else if (letter !== STRUCTURE) body.push(...access(NUMBERS[letter].load, 0));
  }
  body.push(CALL, 0);
  if (actual !== result) {
    if (actual !== VOID) body.push(DROP);
    if (isStored(result)) body.push(...constant(0));
  }
  if (isStored(result)) body.push(...access(actual === result ? NUMBERS[result].store : I32_STORE, 0));
  const types = [functionType([I32, I32], []), functionType(parameters.flatMap(typesOf), resultsOf(actual))];
  return assemble(types, [['g', FUNCTION, 1], ['m', ...SHARED_MEMORY]], [], body);
}

function compileCall(signature, target, memory) {
  const [result, ...parameters] = signature;
  const others = OTHER_RESULTS.filter((other) => typesOf(other)[0] !== typesOf(result)[0] || other === VOID || result === VOID);
  for (const actual of new Set([result, ...others])) {
    try {
      return instantiate(callWith(result, actual, parameters), { g: target, m: memory });
    } catch (error) {
      if (!(error instanceof WebAssembly.LinkError)) throw error;
    }
  }
}

function compileCallback(signature, record, { memory, table, stackPointer }) {
  const [result, ...parameters] = signature;
  const values = parameters.flatMap(typesOf);
  const pointers = parameters.filter((letter) => letter !== RESULT_ADDRESS).length;
  const firstSlot = RESULT + Math.ceil((4 * pointers) / 16) * 16;
  const frame = values.length;
  const inFrame = (offset) => [LOCAL_GET, ...number(frame), ...constant(offset), I32_ADD];
  const body = [GLOBAL_GET, 0];
  const moves = [];
  let slot = firstSlot;
  let value = 0;
  let position = 0;
  let resultAddress = inFrame(0);
  const keep = (offset, letter) => moves.push(LOCAL_GET, ...number(frame), LOCAL_GET, ...number(value++), ...access(NUMBERS[letter].store, offset));
  for (const letter of parameters) {
    if (letter === RESULT_ADDRESS) {
      resultAddress = [LOCAL_GET, value++];
      continue;
    }
    const pointer = RESULT + 4 * position++;
    if (letter === STRUCTURE) {
      keep(pointer, 'i');
      continue;
    }
    if (letter === LONG_DOUBLE) slot = Math.ceil(slot / 16) * 16;
    moves.push(LOCAL_GET, ...number(frame), ...inFrame(slot), ...access(I32_STORE, pointer));
    if (letter === LONG_DOUBLE) {
      keep(slot, 'l');
      slot += SLOT;
      keep(slot, 'l');
    } else keep(slot, letter);
    slot += SLOT;
  }
  const size = Math.ceil(slot / 16) * 16;
  const read = (offset) => [...constant(record), ...access(I32_LOAD, offset)];
  body.push(...constant(size), I32_SUB, LOCAL_SET, ...number(frame), LOCAL_GET, ...number(frame), GLOBAL_SET, 0, ...moves);
  body.push(...read(INTERFACE), ...resultAddress, ...inFrame(RESULT), ...read(DATA), ...read(HANDLER), CALL_INDIRECT, 1, 0);
  if (isStored(result)) body.push(LOCAL_GET, ...number(frame), ...access(NUMBERS[result].load, 0));
  body.push(LOCAL_GET, ...number(frame), ...constant(size), I32_ADD, GLOBAL_SET, 0);
  const types = [functionType(values, resultsOf(result)), functionType([I32, I32, I32, I32], [])];
  const imports = [['m', ...SHARED_MEMORY], ['t', ...ANY_TABLE], ['s', ...MUTABLE_NUMBER]];
  return instantiate(assemble(types, imports, [I32], body), { m: memory, t: table, s: stackPointer });
}

export default (program) => {
  const textAt = (address) => {
    const bytes = new Uint8Array(program.memory.buffer);
    return String.fromCharCode(...bytes.slice(address, bytes.indexOf(0, address)));
  };

  return {
    compile_call(index, target, signature) {
      program.memory.grow(0);
      const { __indirect_function_table: table } = program.instance.exports;
      const call = compileCall(textAt(signature >>> 0), table.get(target), program.memory);
      if (call) table.set(index, call);
      return Boolean(call);
    },

    compile_callback(index, signature, record) {
      program.memory.grow(0);
      const { __indirect_function_table: table, __stack_pointer: stackPointer } = program.instance.exports;
      table.set(index, compileCallback(textAt(signature >>> 0), record, { memory: program.memory, table, stackPointer }));
    },
  };
};
