import { isDeepStrictEqual } from 'node:util';
import { startVm } from '../vm/vm.mjs';
import { createReport, startServer } from './lsp.mjs';

const ARGUMENTS = ['--log=error', '--background-index=false', '-j=2'];
const ROOT = '/tmp/project';
const C = `file://${ROOT}/main.c`;
const CPP = `file://${ROOT}/main.cpp`;
const C_TEXT = `#include <stdio.h>
#include "point.h"

int main(void) {
  struct point p = { .x = 1, .y = missing };
  return printf("%s\\n", p.x);
}
`;
const CPP_TEXT = `#include <iostream>
#include <map>
#include <string>

int main() {
  std::map<std::string, int> counts;
  counts["a"]++;
  for (const auto &[key, count] : counts) std::cout << key << count << std::endl;
}
`;

const [out] = process.argv.slice(2);
const { vm, check } = await startVm({
  out,
  memoryMiB: 3072,
  packages: ['clang22', 'clang22-extra-tools', 'musl-dev', 'g++'],
});
await check(`
  mkdir ${ROOT} && cd ${ROOT}
  echo 'struct point { int x, y; };' > point.h
  printf 'Index:\\n  StandardLibrary: No\\n' > .clangd
`);

const SCENARIO = {
  start: async ({ command, state }) => {
    state.server = await startServer(vm, command, ARGUMENTS, { cwd: ROOT, env: { PATH: '/opt/wasm/bin:/usr/bin:/bin' } });
    return state.server.name;
  },
  'errors in C': async ({ state: { server } }) => {
    await server.open(C, 'c', C_TEXT);
    return server.diagnostics(C);
  },
  'completion in C': ({ state: { server } }) =>
    server.request('textDocument/completion', { textDocument: { uri: C }, position: { line: 5, character: 27 } }),
  'definition in a header': ({ state: { server } }) =>
    server.request('textDocument/definition', { textDocument: { uri: C }, position: { line: 4, character: 23 } }),
  'first C++ file': async ({ state: { server } }) => {
    await server.open(CPP, 'cpp', CPP_TEXT);
    return server.diagnostics(CPP);
  },
  'hover in C++': ({ state: { server } }) =>
    server.request('textDocument/hover', { textDocument: { uri: CPP }, position: { line: 6, character: 4 } }),
  'error in C++': async ({ state: { server } }) => {
    await server.change(CPP, CPP_TEXT.replace('counts["a"]++', 'counts[1]++'));
    return server.diagnostics(CPP);
  },
  'completion in C++': async ({ state: { server } }) => {
    await server.change(CPP, CPP_TEXT.replace('counts["a"]++', 'counts.em'));
    return server.request('textDocument/completion', { textDocument: { uri: CPP }, position: { line: 6, character: 11 } });
  },
  formatting: ({ state: { server } }) =>
    server.request('textDocument/formatting', { textDocument: { uri: CPP }, options: { tabSize: 2, insertSpaces: true } }),
  exit: ({ state: { server } }) => server.stop(),
};

const sortItems = (result) => {
  result?.items?.sort((a, b) => a.sortText.localeCompare(b.sortText) || a.label.localeCompare(b.label));
  return result;
};
const run = async (command) => {
  const state = {};
  const results = {};
  for (const [name, step] of Object.entries(SCENARIO)) {
    const start = performance.now();
    const result = await step({ command, state }).catch((error) => ({ error: error.message }));
    results[name] = { result: sortItems(result), seconds: (performance.now() - start) / 1000 };
  }
  return results;
};

const emulated = await run('/usr/bin/clangd');
const wasm = await run('/opt/wasm/bin/clangd');
const { report, exitCode } = createReport();
for (const [name, { result, seconds }] of Object.entries(wasm)) {
  const expected = emulated[name];
  report(`${name}, ${expected.seconds.toFixed(2)} s emulated`, seconds,
    (!expected.result?.error && isDeepStrictEqual(result, expected.result))
      || `${JSON.stringify(result).slice(0, 1500)}\n  instead of\n${JSON.stringify(expected.result).slice(0, 1500)}`);
}

await vm.stop();
process.exit(exitCode());
