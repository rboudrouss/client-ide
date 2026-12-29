import { readFileSync, writeFileSync } from 'node:fs';

const [, , source, destination, ...kept] = process.argv;
const [CUSTOM, TYPE, IMPORT, FUNCTION, TABLE, GLOBAL, EXPORT, ELEMENT, CODE] = [0, 1, 2, 3, 4, 6, 7, 9, 10];
const [FUNCTIONS, TABLES, MEMORIES, GLOBALS, TAGS] = [0, 1, 2, 3, 4];
const FUNCTION_TYPE = 0x60;
const FUNCTION_REFERENCE = 0x70;
const I32_CONST = 0x41;
const END = 0x0b;
const TABLE_INIT = [0xfc, 12];
const PASSIVE = 1;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.at = 0;
  }

  get done() {
    return this.at === this.bytes.length;
  }

  byte() {
    return this.bytes[this.at++];
  }

  number() {
    let value = 0;
    for (let factor = 1; ; factor *= 128) {
      const byte = this.byte();
      value += (byte & 0x7f) * factor;
      if (byte < 0x80) return value;
    }
  }

  signed() {
    let value = 0;
    for (let shift = 0; ; ) {
      const byte = this.byte();
      value |= (byte & 0x7f) << shift;
      shift += 7;
      if (byte < 0x80) return shift < 32 && byte & 0x40 ? value | (-1 << shift) : value;
    }
  }

  take(length) {
    this.at += length;
    return this.bytes.subarray(this.at - length, this.at);
  }

  text() {
    return decoder.decode(this.take(this.number()));
  }

  limits() {
    const hasMaximum = this.byte() & 1;
    this.number();
    if (hasMaximum) this.number();
  }
}

function number(value) {
  const bytes = [];
  for (let rest = value; ; ) {
    const low = rest % 128;
    rest = Math.floor(rest / 128);
    bytes.push(rest ? low | 0x80 : low);
    if (!rest) return bytes;
  }
}

function constant(value) {
  const bytes = number(value);
  if (bytes.at(-1) & 0x40) bytes.push(bytes.pop() | 0x80, 0);
  return [I32_CONST, ...bytes];
}

const text = (value) => [...number(encoder.encode(value).length), ...encoder.encode(value)];
const section = (id, ...parts) => Buffer.concat([Buffer.from([id, ...number(parts.reduce((size, part) => size + part.length, 0))]), ...parts.map((part) => Buffer.from(part))]);

const module = new Reader(readFileSync(source));
const header = module.take(8);
const sections = [];
while (!module.done) {
  const id = module.byte();
  sections.push({ id, content: module.take(module.number()) });
}
const reading = (id) => new Reader(sections.find((each) => each.id === id).content);
const items = (reader, read) => Array.from({ length: reader.number() }, (_, index) => read(index));

function append(id, item) {
  const target = sections.find((each) => each.id === id);
  const reader = new Reader(target.content);
  const count = reader.number();
  target.content = Buffer.concat([Buffer.from(number(count + 1)), target.content.subarray(reader.at), Buffer.from(item)]);
  return count;
}

const importedCounts = [0, 0, 0, 0, 0];
const imports = reading(IMPORT);
items(imports, () => {
  imports.text();
  imports.text();
  const kind = imports.byte();
  importedCounts[kind]++;
  if (kind === FUNCTIONS) imports.number();
  if (kind === TABLES || kind === TAGS) imports.byte();
  if (kind === TAGS) imports.number();
  if (kind === TABLES || kind === MEMORIES) imports.limits();
  if (kind === GLOBALS) imports.take(2);
});

const types = reading(TYPE);
const procedure = items(types, () => {
  if (types.byte() !== FUNCTION_TYPE) throw new Error('a type is not that of a function');
  return types.take(types.number()).length + types.take(types.number()).length;
}).indexOf(0);

const globals = reading(GLOBAL);
const addresses = items(globals, () => {
  const [, isMutable] = globals.take(2);
  const instruction = globals.byte();
  if (instruction !== I32_CONST) throw new Error('a global is not a constant');
  const value = globals.signed() >>> 0;
  if (globals.byte() !== END) throw new Error('a global is not a constant');
  return isMutable ? undefined : value;
});

const exported = reading(EXPORT);
const stay = [];
const functions = [];
const variables = {};
items(exported, () => {
  const name = exported.text();
  const kind = exported.byte();
  const index = exported.number();
  const address = kind === GLOBALS ? addresses[index - importedCounts[GLOBALS]] : undefined;
  if (kind === FUNCTIONS && !kept.includes(name)) functions.push({ name, index });
  else if (address !== undefined) variables[name] = address;
  else stay.push([...text(name), kind, ...number(index)]);
});

const loader = importedCounts[FUNCTIONS] + append(FUNCTION, number(procedure));
const table = importedCounts[TABLES] + append(TABLE, [FUNCTION_REFERENCE, 0, 0]);
const segment = append(ELEMENT, [PASSIVE, 0, ...number(functions.length), ...functions.flatMap(({ index }) => number(index))]);
const body = [0, ...constant(0), ...constant(0), ...constant(functions.length), ...TABLE_INIT, ...number(segment), ...number(table), END];
append(CODE, [...number(body.length), ...body]);
stay.push([...text('symbols'), TABLES, ...number(table)], [...text('load_symbols'), FUNCTIONS, ...number(loader)]);
sections.find(({ id }) => id === EXPORT).content = Buffer.from([...number(stay.length), ...stay.flat()]);
const description = JSON.stringify({ functions: functions.map(({ name }) => name), variables });

writeFileSync(destination, Buffer.concat([
  header,
  ...sections.map(({ id, content }) => section(id, content)),
  section(CUSTOM, text('client-ide.symbols'), encoder.encode(description)),
]), { mode: 0o755 });
