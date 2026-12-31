const includedIn = (flags = '') => [...flags.matchAll(/-(?:isystem|I)\s*(\S+)/g)].map(([, directory]) => directory).join(':');

export const GUEST_SERVERS = [
  {
    name: 'clangd',
    command: '/opt/wasm/bin/clangd',
    args: ['--log=error', '--background-index=false', '-j=2'],
    env: ({ CPATH, NIX_CFLAGS_COMPILE }) => ({ CPATH: [CPATH, includedIn(NIX_CFLAGS_COMPILE)].filter(Boolean).join(':') }),
    languages: ['c', 'cpp'],
  },
  { name: 'gopls', command: '/opt/wasm/bin/gopls', languages: ['go', 'go.mod'] },
  { name: 'nil', command: '/usr/local/bin/nil', languages: ['nix'] },
  {
    name: 'ocamllsp',
    command: '/opt/wasm/bin/ocamllsp',
    env: ({ OCAMLLIB = '/usr/lib/ocaml' }) => ({ OCAMLLIB }),
    languages: ['ocaml', 'ocaml.interface', 'ocaml.menhir', 'ocaml.ocamllex'],
  },
  { name: 'ruby-lsp', command: '/opt/wasm/sdk/ruby/language-server', languages: ['ruby'] },
];
