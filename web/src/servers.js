export const GUEST_SERVERS = [
  { name: 'clangd', command: '/opt/wasm/bin/clangd', args: ['--log=error', '--background-index=false', '-j=2'], languages: ['c', 'cpp'] },
  { name: 'gopls', command: '/opt/wasm/bin/gopls', languages: ['go', 'go.mod'] },
  {
    name: 'ocamllsp',
    command: '/opt/wasm/bin/ocamllsp',
    env: { OCAMLLIB: '/usr/lib/ocaml' },
    languages: ['ocaml', 'ocaml.interface', 'ocaml.menhir', 'ocaml.ocamllex'],
  },
];
