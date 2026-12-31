import { readFileSync, writeFileSync } from 'node:fs'

const I32 = 0x7f, I64 = 0x7e, F32 = 0x7d, F64 = 0x7c, V128 = 0x7b
const EMPTY = 0x40
const SECTION = { custom: 0, type: 1, import: 2, code: 10 }
const OP = {
  unreachable: 0x00, block: 0x02, loop: 0x03, if: 0x04, else: 0x05, throw: 0x08, throwRef: 0x0a, end: 0x0b,
  br: 0x0c, brIf: 0x0d, brTable: 0x0e, return: 0x0f, call: 0x10, callIndirect: 0x11, returnCall: 0x12, returnCallIndirect: 0x13,
  tryTable: 0x1f, localGet: 0x20, localSet: 0x21, localTee: 0x22, globalGet: 0x23, globalSet: 0x24,
}
const FRAME_ALIGNMENT = 16

const [input, output] = process.argv.slice(2)
const bytes = readFileSync(input)

class Reader {
  constructor(at) { this.at = at }
  byte() { return bytes[this.at++] }
  unsigned() {
    let result = 0, scale = 1, byte
    do {
      byte = bytes[this.at++]
      result += (byte & 0x7f) * scale
      scale *= 128
    } while (byte & 0x80)
    return result
  }
  skipNumber() { while (bytes[this.at++] & 0x80); }
  name() {
    const length = this.unsigned()
    this.at += length
    return bytes.toString('utf8', this.at - length, this.at)
  }
  list(read) { return Array.from({ length: this.unsigned() }, read) }
}

const unsigned = (value) => {
  const encoded = []
  do {
    const byte = value % 128
    value = Math.floor(value / 128)
    encoded.push(value ? byte | 0x80 : byte)
  } while (value)
  return encoded
}
const signed = (value) => {
  const encoded = []
  for (;;) {
    const byte = value & 0x7f
    value >>= 7
    if ((value === 0 && !(byte & 0x40)) || (value === -1 && byte & 0x40)) return [...encoded, byte]
    encoded.push(byte | 0x80)
  }
}

const sections = []
for (let at = 8; at < bytes.length;) {
  const reader = new Reader(at + 1), size = reader.unsigned()
  sections.push({ id: bytes[at], start: at, content: reader.at, end: reader.at + size })
  at = reader.at + size
}
const section = (id) => sections.find((found) => found.id === id)

const types = new Reader(section(SECTION.type).content)
const signatures = types.list(() => {
  if (types.byte() !== 0x60) throw new Error('only the types of functions are known')
  return { params: types.list(() => types.byte()), results: types.list(() => types.byte()) }
})

const functions = [], tags = [], globals = []
const isLibrary = sections[0].id === SECTION.custom && new Reader(sections[0].content).name() === 'dylink.0'
let stackPointer = isLibrary ? undefined : 0
const limits = (reader) => {
  const flags = reader.byte()
  reader.skipNumber()
  if (flags & 1) reader.skipNumber()
}
const imports = new Reader(section(SECTION.import).content)
imports.list(() => {
  imports.name()
  const name = imports.name()
  const kind = imports.byte()
  if (kind === 0) functions.push({ signature: signatures[imports.unsigned()], imported: true })
  else if (kind === 1) { imports.byte(); limits(imports) }
  else if (kind === 2) limits(imports)
  else if (kind === 3) {
    if (name === '__stack_pointer') stackPointer = globals.length
    globals.push(imports.byte())
    imports.byte()
  }
  else { imports.byte(); tags.push(signatures[imports.unsigned()]) }
})
const importedFunctions = functions.length
const declared = new Reader(section(3).content)
declared.list(() => functions.push({ signature: signatures[declared.unsigned()] }))
if (section(13)) {
  const reader = new Reader(section(13).content)
  reader.list(() => { reader.byte(); tags.push(signatures[reader.unsigned()]) })
}
const globalSection = new Reader(section(6)?.content)
if (section(6)) globalSection.list(() => {
  globals.push(globalSection.byte())
  globalSection.byte()
  const constant = globalSection.byte()
  if (constant === 0x43) globalSection.at += 4
  else if (constant === 0x44) globalSection.at += 8
  else globalSection.skipNumber()
  if (globalSection.byte() !== OP.end) throw new Error('a global has an unknown initial value')
})
const code = new Reader(section(SECTION.code).content)
code.list(() => 0).forEach((_, index) => {
  const size = code.unsigned()
  Object.assign(functions[importedFunctions + index], { start: code.at, end: code.at + size })
  code.at += size
})

const NUMERIC = []
const numeric = (first, last, operands, result, pointerless = false) => {
  for (let op = first; op <= last; op++) NUMERIC[op] = { operands, result, pointerless }
}
numeric(0x45, 0x45, 1, I32, true)
numeric(0x46, 0x4f, 2, I32, true)
numeric(0x50, 0x50, 1, I32, true)
numeric(0x51, 0x66, 2, I32, true)
numeric(0x67, 0x69, 1, I32, true)
numeric(0x6a, 0x78, 2, I32)
numeric(0x79, 0x7b, 1, I64, true)
numeric(0x7c, 0x8a, 2, I64)
numeric(0x8b, 0x91, 1, F32, true)
numeric(0x92, 0x98, 2, F32, true)
numeric(0x99, 0x9f, 1, F64, true)
numeric(0xa0, 0xa6, 2, F64, true)
numeric(0xa7, 0xa7, 1, I32)
numeric(0xa8, 0xab, 1, I32, true)
numeric(0xac, 0xad, 1, I64)
numeric(0xae, 0xb1, 1, I64, true)
numeric(0xb2, 0xb6, 1, F32, true)
numeric(0xb7, 0xbb, 1, F64, true)
numeric(0xbc, 0xbc, 1, I32, true)
numeric(0xbd, 0xbd, 1, I64, true)
numeric(0xbe, 0xbe, 1, F32, true)
numeric(0xbf, 0xbf, 1, F64, true)
numeric(0xc0, 0xc1, 1, I32, true)
numeric(0xc2, 0xc4, 1, I64, true)

const LOADS = [I32, I64, F32, F64, I32, I32, I32, I32, I64, I64, I64, I64, I64, I64]
const ATOMIC_TYPES = [I32, I64, I32, I32, I64, I64, I64]
const VECTOR = { store: 11, constant: 12, shuffle: 13, firstLane: 21, lastLane: 34, firstMemoryLane: 84, firstStoreLane: 88, lastMemoryLane: 91, firstZeroLoad: 92, lastZeroLoad: 93 }
const LANES = [I32, I32, 0, I32, I32, 0, I32, 0, I64, 0, F32, 0, F64, 0]
const within = (ranges) => new Set(ranges.flatMap(([first, last = first]) => Array.from({ length: last - first + 1 }, (_, i) => first + i)))
const VECTOR_TO_NUMBER = within([[83], [99, 100], [131, 132], [163, 164], [195, 196]])
const VECTOR_UNARY = within([[15, 20], [77], [94, 98], [103, 106], [116, 117], [122], [124, 129], [135, 138], [148], [160, 161], [167, 170], [192, 193], [199, 202], [224, 227], [236, 239], [248, 255], [257, 260]])
const VECTOR_TERNARY = within([[82], [261, 268], [275]])
const isPointer = (type) => type === I32 || type === I64

function decode(from, to) {
  const reader = new Reader(from), instructions = []
  const memoryArgument = () => { reader.skipNumber(); reader.skipNumber() }
  while (reader.at < to) {
    const instruction = { op: reader.byte(), start: reader.at - 1, end: 0, operands: 0, result: 0, pointerless: false }
    const { op } = instruction
    const effect = (operands, result = 0, pointerless = false) => Object.assign(instruction, { operands, result, pointerless })
    if (NUMERIC[op]) Object.assign(instruction, NUMERIC[op])
    else if (op === OP.block || op === OP.loop || op === OP.if || op === OP.tryTable) {
      const first = bytes[reader.at]
      if (first === EMPTY) { reader.at++; instruction.signature = { params: [], results: [] } }
      else if (first >= 0x40 && first < 0x80) { reader.at++; instruction.signature = { params: [], results: [first] } }
      else instruction.signature = signatures[reader.unsigned()]
      if (op === OP.tryTable) {
        instruction.catches = reader.list(() => {
          if (reader.byte() < 2) reader.unsigned()
          return reader.unsigned()
        })
      }
    } else if (op === OP.br || op === OP.brIf) instruction.labels = [reader.unsigned()]
    else if (op === OP.brTable) {
      instruction.labels = reader.list(() => reader.unsigned())
      instruction.labels.push(reader.unsigned())
    } else if (op === OP.call || op === OP.returnCall) {
      instruction.callee = functions[reader.unsigned()]
      instruction.signature = instruction.callee.signature
    } else if (op === OP.callIndirect || op === OP.returnCallIndirect) {
      instruction.signature = signatures[reader.unsigned()]
      reader.skipNumber()
    } else if (op === OP.throw) instruction.signature = tags[reader.unsigned()]
    else if (op >= OP.localGet && op <= OP.localTee) instruction.local = reader.unsigned()
    else if (op === OP.globalGet) {
      const global = reader.unsigned()
      effect(0, globals[global], global === stackPointer)
    } else if (op === OP.globalSet) { reader.skipNumber(); effect(1) }
    else if (op === 0x1a) effect(1)
    else if (op === 0x1b) instruction.select = true
    else if (op === 0x1c) { instruction.select = true; reader.list(() => reader.byte()) }
    else if (op === 0x25) { reader.skipNumber(); effect(1, 0x70, true) }
    else if (op === 0x26) { reader.skipNumber(); effect(2) }
    else if (op >= 0x28 && op <= 0x35) { memoryArgument(); effect(1, LOADS[op - 0x28], (op > 0x2b && op < 0x30) || (op > 0x2f && op < 0x34)) }
    else if (op >= 0x36 && op <= 0x3e) { memoryArgument(); effect(2) }
    else if (op === 0x3f) { reader.skipNumber(); effect(0, I32, true) }
    else if (op === 0x40) { reader.skipNumber(); effect(1, I32, true) }
    else if (op === 0x41) { reader.skipNumber(); effect(0, I32, true) }
    else if (op === 0x42) { reader.skipNumber(); effect(0, I64, true) }
    else if (op === 0x43) { reader.at += 4; effect(0, F32, true) }
    else if (op === 0x44) { reader.at += 8; effect(0, F64, true) }
    else if (op === 0xd0) { reader.skipNumber(); effect(0, 0x70, true) }
    else if (op === 0xd1) effect(1, I32, true)
    else if (op === 0xd2) { reader.skipNumber(); effect(0, 0x70, true) }
    else if (op === 0xfc) {
      const extended = reader.unsigned()
      if (extended < 8) effect(1, extended < 4 ? I32 : I64, true)
      else if (extended === 9 || extended === 13) reader.skipNumber()
      else if (extended === 11 || extended === 17) { reader.skipNumber(); effect(3) }
      else if (extended === 15) { reader.skipNumber(); effect(2, I32, true) }
      else if (extended === 16) { reader.skipNumber(); effect(0, I32, true) }
      else { reader.skipNumber(); reader.skipNumber(); effect(3) }
    } else if (op === 0xfd) {
      const vector = reader.unsigned()
      if (vector <= VECTOR.store || (vector >= VECTOR.firstMemoryLane && vector <= VECTOR.lastZeroLoad)) memoryArgument()
      if (vector === VECTOR.constant || vector === VECTOR.shuffle) reader.at += 16
      if ((vector >= VECTOR.firstLane && vector <= VECTOR.lastLane) || (vector >= VECTOR.firstMemoryLane && vector <= VECTOR.lastMemoryLane)) reader.at++
      const lane = LANES[vector - VECTOR.firstLane]
      if (vector === VECTOR.store || (vector >= VECTOR.firstStoreLane && vector <= VECTOR.lastMemoryLane)) effect(2)
      else if (vector < VECTOR.store || vector === VECTOR.firstZeroLoad || vector === VECTOR.lastZeroLoad || VECTOR_UNARY.has(vector)) effect(1, V128, true)
      else if (vector === VECTOR.constant) effect(0, V128, true)
      else if (lane) effect(1, lane)
      else if (VECTOR_TO_NUMBER.has(vector)) effect(1, I32, true)
      else effect(VECTOR_TERNARY.has(vector) ? 3 : 2, V128, true)
    } else if (op === 0xfe) {
      const atomic = reader.unsigned()
      if (atomic === 3) reader.at++
      else {
        memoryArgument()
        if (atomic === 0) effect(2, I32, true)
        else if (atomic < 3) { effect(3, I32, true); instruction.waits = true }
        else if (atomic < 0x17) effect(1, ATOMIC_TYPES[atomic - 0x10])
        else if (atomic < 0x1e) effect(2)
        else effect(atomic < 0x48 ? 2 : 3, ATOMIC_TYPES[(atomic - 0x1e) % 7])
      }
    } else if (![OP.unreachable, 0x01, OP.else, OP.end, OP.return, OP.throwRef].includes(op)) {
      throw new Error(`unknown instruction 0x${op.toString(16)} at ${reader.at}`)
    }
    instruction.end = reader.at
    instructions.push(instruction)
  }
  return instructions
}

function body(declaration) {
  const reader = new Reader(declaration.start)
  const locals = [...declaration.signature.params]
  reader.list(() => {
    const count = reader.unsigned(), type = reader.byte()
    for (let i = 0; i < count; i++) locals.push(type)
  })
  return { locals, instructions: decode(reader.at, declaration.end), declarations: declaration.start, instructionsStart: reader.at }
}

const callers = new Map(functions.map((declaration) => [declaration, []]))
const scanned = []
for (const declaration of functions) {
  if (!declaration.imported) {
    for (const { op, callee, waits } of body(declaration).instructions) {
      if (callee) callers.get(callee).push(declaration)
      if (waits || op === OP.callIndirect || op === OP.returnCallIndirect) declaration.scanned = true
    }
  } else declaration.scanned = true
  if (declaration.scanned) scanned.push(declaration)
}
for (const declaration of scanned) {
  for (const caller of callers.get(declaration)) {
    if (caller.scanned) continue
    caller.scanned = true
    scanned.push(caller)
  }
}
const collects = ({ op, callee }) => op === OP.callIndirect || (op === OP.call && callee.scanned)

function findStacked({ locals, instructions }, parameters, pointerlessLocals) {
  const stack = [], frames = [{ height: 0, results: [], dead: false }]
  const spilled = new Map(), definitions = new Map()
  const pop = () => {
    const { height, dead } = frames.at(-1)
    if (stack.length > height) return stack.pop()
    if (!dead) throw new Error('the stack of the module is empty')
    return { type: I32, pointerless: true }
  }
  const popAll = (count) => { for (let i = 0; i < count; i++) pop() }
  const push = (type, producer, pointerless) => stack.push({ type, producer, pointerless: pointerless || !isPointer(type) })
  const stop = () => {
    stack.length = frames.at(-1).height
    frames.at(-1).dead = true
  }
  instructions.forEach((instruction, index) => {
    const { op, signature } = instruction
    if (op === OP.block || op === OP.loop || op === OP.if || op === OP.tryTable) {
      if (op === OP.if) pop()
      popAll(signature.params.length)
      frames.push({ height: stack.length, results: signature.results, dead: frames.at(-1).dead, outerDead: frames.at(-1).dead })
      for (const type of signature.params) push(type, index, false)
    } else if (op === OP.else) {
      const frame = frames.at(-1)
      stack.length = frame.height
      frame.dead = frame.outerDead
    } else if (op === OP.end) {
      const { height, results } = frames.pop()
      if (!frames.length) return
      stack.length = height
      for (const type of results) push(type, index, false)
    } else if (op === OP.br || op === OP.brTable || op === OP.return || op === OP.unreachable || op === OP.throw || op === OP.throwRef ||
      op === OP.returnCall || op === OP.returnCallIndirect) stop()
    else if (op === OP.brIf) pop()
    else if (op === OP.call || op === OP.callIndirect) {
      popAll(signature.params.length + (op === OP.callIndirect ? 1 : 0))
      if (collects(instruction) && !frames.at(-1).dead) {
        stack.forEach((entry, depth) => { if (!entry.pointerless) spilled.set(entry.producer, { depth, type: entry.type }) })
      }
      for (const type of signature.results) push(type, index, false)
    } else if (op === OP.localGet) push(locals[instruction.local], index, pointerlessLocals.has(instruction.local))
    else if (op === OP.localSet || op === OP.localTee) {
      const { pointerless } = pop()
      definitions.set(index, pointerless)
      if (op === OP.localTee) push(locals[instruction.local], index, pointerless)
    } else if (instruction.select) {
      pop()
      const right = pop(), left = pop()
      push(left.type, index, left.pointerless && right.pointerless)
    } else {
      let pointerless = instruction.operands > 0 && instruction.operands < 3 && op >= 0x6a && op <= 0xad
      for (let i = 0; i < instruction.operands; i++) if (!pop().pointerless) pointerless = false
      if (instruction.result) push(instruction.result, index, pointerless || instruction.pointerless)
    }
  })
  const withPointers = new Set([...Array(parameters).keys()])
  for (const [index, pointerless] of definitions) if (!pointerless) withPointers.add(instructions[index].local)
  return { spilled, definitions, pointerless: new Set(locals.keys().filter((local) => !withPointers.has(local))) }
}

function findSpilledLocals({ locals, instructions }, parameters) {
  const words = (locals.length + 31) >> 5
  const empty = () => new Uint32Array(2 * words)
  const loops = new Map(), needed = new Set()
  const unite = (target, source) => { for (let i = 0; i < target.length; i++) target[i] |= source[i] }
  let state, changed = true
  while (changed) {
    changed = false
    state = empty()
    const labels = [{ op: OP.block, target: empty(), catches: [] }]
    const label = (depth) => labels[labels.length - 1 - depth].target
    const matching = []
    for (let i = 0, open = []; i < instructions.length; i++) {
      const { op } = instructions[i]
      if (op === OP.block || op === OP.loop || op === OP.if || op === OP.tryTable) open.push(i)
      else if (op === OP.end && open.length) matching[i] = open.pop()
    }
    for (let index = instructions.length - 1; index >= 0; index--) {
      const instruction = instructions[index], { op } = instruction
      const has = (local) => state[words + (local >> 5)] & (1 << (local & 31))
      if (op === OP.end) {
        const opening = matching[index]
        if (opening === undefined) continue
        const start = instructions[opening]
        if (start.op === OP.loop && !loops.has(opening)) loops.set(opening, empty())
        const frame = { op: start.op, target: start.op === OP.loop ? loops.get(opening) : state.slice(), catches: [] }
        if (start.op === OP.tryTable) frame.catches = start.catches.map((depth) => label(depth))
        labels.push(frame)
      } else if (op === OP.else) {
        const frame = labels.at(-1)
        frame.otherwise = state
        state = frame.target.slice()
      } else if (op === OP.if) {
        const frame = labels.pop()
        unite(state, frame.otherwise ?? frame.target)
      } else if (op === OP.block || op === OP.tryTable) labels.pop()
      else if (op === OP.loop) {
        labels.pop()
        const known = loops.get(index)
        if (state.some((word, i) => word & ~known[i])) {
          unite(known, state)
          changed = true
        }
      } else if (op === OP.br || op === OP.brTable) {
        state = empty()
        for (const depth of instruction.labels) unite(state, label(depth))
      } else if (op === OP.brIf) unite(state, label(instruction.labels[0]))
      else if (op === OP.return || op === OP.unreachable || op === OP.returnCall || op === OP.returnCallIndirect) state = empty()
      else if (op === OP.throw || op === OP.throwRef || op === OP.call || op === OP.callIndirect) {
        if (op === OP.throw || op === OP.throwRef) state = empty()
        for (const { catches } of labels) for (const target of catches) unite(state, target)
        if (collects(instruction)) for (let i = 0; i < words; i++) state[words + i] |= state[i]
      } else if (op === OP.localGet) state[instruction.local >> 5] |= 1 << (instruction.local & 31)
      else if (op === OP.localSet || op === OP.localTee) {
        const { local } = instruction
        if (has(local)) needed.add(index)
        state[local >> 5] &= ~(1 << (local & 31))
        state[words + (local >> 5)] &= ~(1 << (local & 31))
      }
    }
  }
  const atEntry = []
  for (let local = 0; local < parameters; local++) if (state[words + (local >> 5)] & (1 << (local & 31))) atEntry.push(local)
  return { needed, atEntry }
}

function rewrite(declaration) {
  const { signature } = declaration
  const parsed = body(declaration), { locals, instructions } = parsed
  if (!instructions.some(collects)) return
  const parameters = signature.params.length
  let stacked = findStacked(parsed, parameters, new Set())
  for (let count = -1; count !== stacked.pointerless.size;) {
    count = stacked.pointerless.size
    stacked = findStacked(parsed, parameters, stacked.pointerless)
  }
  const { needed, atEntry } = findSpilledLocals(parsed, parameters)
  const slots = new Map()
  let size = 0
  const slot = (key, type) => {
    if (!slots.has(key)) {
      const bytesNeeded = type === I64 ? 8 : 4
      size = (size + bytesNeeded - 1) & -bytesNeeded
      slots.set(key, size)
      size += bytesNeeded
    }
    return slots.get(key)
  }
  const frame = locals.length, temporaries = { [I32]: frame + 1, [I64]: frame + 2 }
  const store = (type, local, offset) => [OP.localGet, ...unsigned(frame), OP.localGet, ...unsigned(local), ...(type === I64 ? [0x37, 3] : [0x36, 2]), ...unsigned(offset)]
  const saveLocal = (local) => (isPointer(locals[local]) ? store(locals[local], local, slot(local, locals[local])) : [])
  const entry = atEntry.flatMap(saveLocal)
  const additions = new Map()
  for (const index of needed) {
    if (!stacked.definitions.get(index) && stacked.definitions.has(index)) additions.set(index, saveLocal(instructions[index].local))
  }
  for (const [index, { depth, type }] of stacked.spilled) {
    const instruction = instructions[index], offset = slot(`${type} ${depth}`, type)
    const fromLocal = instruction.op === OP.localGet || instruction.op === OP.localTee
    const temporary = temporaries[type]
    additions.set(index, [...(additions.get(index) ?? []), ...(fromLocal
      ? store(type, instruction.local, offset)
      : [OP.localSet, ...unsigned(temporary), ...store(type, temporary, offset), OP.localGet, ...unsigned(temporary)])])
  }
  if (!size) return
  if (stackPointer === undefined) throw new Error('the module does not use the stack pointer')
  size = (size + FRAME_ALIGNMENT - 1) & -FRAME_ALIGNMENT
  if (signature.results.length > 1) throw new Error('functions with several results are not known')
  const leave = [OP.localGet, ...unsigned(frame), 0x41, ...signed(size), 0x6a, OP.globalSet, ...unsigned(stackPointer)]
  const pieces = [Buffer.from([
    OP.globalGet, ...unsigned(stackPointer), 0x41, ...signed(size), 0x6b, OP.localTee, ...unsigned(frame), OP.globalSet, ...unsigned(stackPointer), ...entry,
    OP.block, signature.results[0] ?? EMPTY,
  ])]
  let copied = parsed.instructionsStart
  const insertAt = (at, inserted) => {
    pieces.push(bytes.subarray(copied, at), Buffer.from(inserted))
    copied = at
  }
  instructions.forEach(({ op, start, end }, index) => {
    if (op === OP.return || op === OP.returnCall || op === OP.returnCallIndirect) insertAt(start, leave)
    if (additions.has(index)) insertAt(end, additions.get(index))
  })
  insertAt(declaration.end, [...leave, OP.end])
  const declarations = new Reader(parsed.declarations), groups = declarations.unsigned()
  const header = Buffer.concat([
    Buffer.from(unsigned(groups + 2)), bytes.subarray(declarations.at, parsed.instructionsStart), Buffer.from([2, I32, 1, I64]),
  ])
  return { content: Buffer.concat([header, ...pieces]), size }
}

const rewritten = [], frames = []
let count = 0
for (const declaration of functions.slice(importedFunctions)) {
  const result = rewrite(declaration)
  if (result) {
    count++
    frames.push(result.size)
  }
  const content = result?.content ?? bytes.subarray(declaration.start, declaration.end)
  rewritten.push(Buffer.from(unsigned(content.length)), content)
}
const newCode = Buffer.concat([Buffer.from(unsigned(functions.length - importedFunctions)), ...rewritten])
const kept = sections.filter(({ id, content }) => id !== SECTION.custom || ['dylink.0', 'name'].includes(new Reader(content).name()))
writeFileSync(output, Buffer.concat([
  bytes.subarray(0, 8),
  ...kept.flatMap(({ id, start, end }) => (id === SECTION.code ? [Buffer.from([id, ...unsigned(newCode.length)]), newCode] : [bytes.subarray(start, end)])),
]))
frames.sort((a, b) => a - b)
console.log(`${count} of ${functions.length - importedFunctions} functions keep pointers in memory, ${frames[count >> 1]} bytes in the middle, ${frames.at(-1)} at most`)
