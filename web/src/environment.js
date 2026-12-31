export const HOME = '/home/user';
export const OPENGL_DRIVER = `${HOME}/.local/state/client-ide/opengl-driver`;
const PARALLELISM = String(navigator.hardwareConcurrency);
const COMPILERS_THAT_FIT_IN_MEMORY = String(Math.min(navigator.hardwareConcurrency, 8));

export const ENVIRONMENT = {
  HOME,
  PATH: `${HOME}/.local/bin:${HOME}/.cargo/bin:${HOME}/go/bin:${HOME}/.local/share/gem/bin:${HOME}/.nix-profile/bin:/opt/wasm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
  CARGO_BUILD_JOBS: COMPILERS_THAT_FIT_IN_MEMORY,
  DUNE_JOBS: PARALLELISM,
  GEM_HOME: `${HOME}/.local/share/gem`,
  GOFLAGS: `-p=${PARALLELISM}`,
  NPM_CONFIG_PREFIX: `${HOME}/.local`,
  PIP_BREAK_SYSTEM_PACKAGES: '1',
  PIP_DISABLE_PIP_VERSION_CHECK: '1',
  PIP_NO_COMPILE: '0',
  NODE_EXTRA_CA_CERTS: '/usr/local/share/ca-certificates/client-ide.crt',
  NIX_SSL_CERT_FILE: '/etc/ssl/certs/ca-certificates.crt',
  REQUESTS_CA_BUNDLE: '/etc/ssl/certs/ca-certificates.crt',
};
