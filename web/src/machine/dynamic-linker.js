const LINKED = 0;
const LACKS_LIBRARY = 1;
const FAILED = 2;
const [NAME, ENTRY, MEMORY, TABLE] = [0, 4, 8, 12];
const [MEMORY_INFORMATION, NEEDED, IMPORT_INFORMATION] = [1, 2, 4];
const WEAK = 1;
const FUNCTION = 'GOT.func';
const VARIABLE = 'GOT.mem';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

class LackingLibrary extends Error {}

function describe(module) {
  const [section] = WebAssembly.Module.customSections(module, 'dylink.0');
  if (!section) throw new Error('it is not a shared library');
  const bytes = new Uint8Array(section);
  let at = 0;
  const number = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes[at++];
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
  };
  const text = () => {
    const length = number();
    at += length;
    return decoder.decode(bytes.subarray(at - length, at));
  };
  const library = { size: 0, alignment: 1, entries: 0, needed: [], optional: new Set() };
  while (at < bytes.length) {
    const kind = number();
    const end = number() + at;
    if (kind === MEMORY_INFORMATION) {
      library.size = number();
      library.alignment = 2 ** number();
      library.entries = number();
    } else if (kind === NEEDED) library.needed = Array.from({ length: number() }, text);
    else if (kind === IMPORT_INFORMATION) {
      for (let count = number(); count; count--) {
        text();
        const symbol = text();
        if (number() & WEAK) library.optional.add(symbol);
      }
    }
    at = end;
  }
  return library;
}

const constant = (value) => new WebAssembly.Global({ value: 'i32' }, value);
const mutable = (value) => new WebAssembly.Global({ value: 'i32', mutable: true }, value);

function symbolsOf({ module, instance }) {
  const { symbols: table, load_symbols: load, ...exports } = instance.exports;
  const { functions, variables } = JSON.parse(decoder.decode(WebAssembly.Module.customSections(module, 'client-ide.symbols')[0]));
  table.grow(functions.length);
  load();
  const positions = new Map(functions.map((name, position) => [name, position]));
  return (symbol) => {
    if (positions.has(symbol)) return table.get(positions.get(symbol));
    if (Object.hasOwn(variables, symbol)) return constant(variables[symbol]);
    return exports[symbol];
  };
}

export default (program) => {
  const libraries = new Map();
  let indexes;
  let symbolOfProgram;
  let callOnNewStack;
  let failFirstStack;
  const suspended = new Map();

  const view = () => new DataView(program.memory.buffer);
  const textAt = (address) => {
    const bytes = new Uint8Array(program.memory.buffer);
    return decoder.decode(bytes.slice(address, bytes.indexOf(0, address)));
  };

  function recordEntries(table, from, to) {
    for (let index = from; index < to; index++) {
      const entry = table.get(index);
      if (entry && !indexes.has(entry)) indexes.set(entry, index);
    }
  }

  function indexOf(table, target) {
    if (!indexes) {
      indexes = new Map();
      recordEntries(table, 0, table.length);
    }
    return indexes.get(target);
  }

  function allocate(size, alignment) {
    const { malloc } = program.instance.exports;
    const address = malloc(size + alignment) >>> 0;
    if (!address) throw new Error('not enough memory');
    new Uint8Array(program.memory.buffer).fill(0, address, address + size + alignment);
    return Math.ceil(address / alignment) * alignment;
  }

  function link(bytes, record) {
    const { exports } = program.instance;
    const { __indirect_function_table: table } = exports;
    const name = textAt(view().getUint32(record + NAME, true));
    const entry = view().getUint32(record + ENTRY, true);
    const module = new WebAssembly.Module(bytes);
    const { size, alignment, entries, needed, optional } = describe(module);
    for (const library of needed) if (!libraries.has(library)) throw new LackingLibrary(library);

    symbolOfProgram ??= symbolsOf(program);
    const find = (symbol) => {
      const found = symbolOfProgram(`__wrap_${symbol}`) ?? symbolOfProgram(symbol) ?? needed.map((library) => libraries.get(library)[symbol]).find((each) => each !== undefined);
      if (found === undefined && !optional.has(symbol)) throw new Error(`it lacks ${symbol}`);
      return found;
    };

    let memoryBase = view().getUint32(record + MEMORY, true);
    let tableBase = view().getUint32(record + TABLE, true);
    const isFirst = !tableBase;
    const imported = WebAssembly.Module.imports(module);
    const targets = imported.filter((item) => item.module === FUNCTION).map((item) => find(item.name));
    const added = [...new Set(targets)].filter((target) => target && indexOf(table, target) === undefined);
    if (isFirst) {
      memoryBase = allocate(size, alignment);
      tableBase = table.length;
    }
    const end = tableBase + entries + added.length + (entry ? 1 : 0);
    if (table.length < end) table.grow(end - table.length);
    added.forEach((target, position) => {
      table.set(tableBase + entries + position, target);
      indexes.set(target, tableBase + entries + position);
    });

    const imports = {
      env: { memory: program.memory, __indirect_function_table: table, __stack_pointer: exports.__stack_pointer, __memory_base: constant(memoryBase), __table_base: constant(tableBase) },
      [FUNCTION]: {},
      [VARIABLE]: {},
    };
    for (const { module: from, name: symbol } of imported) {
      if (symbol in imports[from]) continue;
      if (from === FUNCTION) imports[from][symbol] = mutable(indexOf(table, find(symbol)) ?? 0);
      else if (from === VARIABLE) imports[from][symbol] = mutable(find(symbol)?.value ?? 0);
      else imports[from][symbol] = find(symbol) ?? (() => { throw new Error(`there is no ${symbol}`); });
    }

    const { exports: own } = new WebAssembly.Instance(module, imports);
    if (own.__tls_size?.value) own.__wasm_init_tls(allocate(own.__tls_size.value, own.__tls_align.value));
    const variables = {};
    for (const [symbol, value] of Object.entries(own)) variables[symbol] = value instanceof WebAssembly.Global ? constant(value.value + memoryBase) : value;
    libraries.set(name, variables);
    if (indexes) recordEntries(table, tableBase, tableBase + entries);
    if (entry) {
      const symbol = textAt(entry);
      if (!own[symbol]) throw new Error(`it lacks ${symbol}`);
      table.set(end - 1, own[symbol]);
    }
    if (isFirst) {
      own.__wasm_apply_data_relocs?.();
      own.__wasm_call_ctors?.();
      view().setUint32(record + MEMORY, memoryBase, true);
      view().setUint32(record + TABLE, tableBase, true);
    }
    return entry ? end - 1 : tableBase;
  }

  const runOnNewStack = (callback, data) => {
    callOnNewStack ??= WebAssembly.promising(program.instance.exports.call_on_this_stack);
    return callOnNewStack(callback, data);
  };

  const tableOf = () => program.instance.exports.__indirect_function_table;

  return {
    reserve_entries(first, count) {
      const table = tableOf();
      const start = first || table.length;
      if (table.length < start + count) table.grow(start + count - table.length);
      return start;
    },

    find_symbol(library, name, known) {
      program.memory.grow(0);
      symbolOfProgram ??= symbolsOf(program);
      const symbol = textAt(name >>> 0);
      const found = library ? libraries.get(textAt(library >>> 0))?.[symbol] : (symbolOfProgram(`__wrap_${symbol}`) ?? symbolOfProgram(symbol));
      if (found === undefined) return 0;
      if (found instanceof WebAssembly.Global) return found.value;
      const index = known || (indexOf(tableOf(), found) ?? tableOf().length);
      const table = tableOf();
      if (table.length <= index) table.grow(index + 1 - table.length);
      table.set(index, found);
      if (indexOf(table, found) === undefined) indexes.set(found, index);
      return index;
    },

    run_on_new_stack: new WebAssembly.Suspending(runOnNewStack),
    switch_stack: new WebAssembly.Suspending((from, to, callback, data) => {
      const { promise, resolve, reject } = Promise.withResolvers();
      failFirstStack ??= reject;
      suspended.set(from, resolve);
      if (callback) Promise.resolve().then(() => runOnNewStack(callback, data)).catch(failFirstStack);
      else {
        suspended.get(to)();
        suspended.delete(to);
      }
      return promise;
    }),
    forget_stack: (stack) => suspended.delete(stack),
    count_parameters: (index) => program.instance.exports.__indirect_function_table.get(index).length,

    link(address, size, record, result, message, room) {
      program.memory.grow(0);
      let text;
      let status;
      try {
        const bytes = new Uint8Array(program.memory.buffer).slice(address >>> 0, (address >>> 0) + size);
        view().setUint32(result >>> 0, link(bytes, record >>> 0), true);
        return LINKED;
      } catch (error) {
        status = error instanceof LackingLibrary ? LACKS_LIBRARY : FAILED;
        text = encoder.encode(error.message).subarray(0, room - 1);
      }
      const written = new Uint8Array(program.memory.buffer);
      written.set(text, message >>> 0);
      written[(message >>> 0) + text.length] = 0;
      return status;
    },
  };
};
