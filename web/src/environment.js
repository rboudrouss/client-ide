export const HOME = '/home/user';
export const PROJECT = `${HOME}/project`;
const PARALLELISM = String(navigator.hardwareConcurrency);

export const ENVIRONMENT = {
  HOME,
  PATH: `${HOME}/.local/bin:${HOME}/.cargo/bin:${HOME}/go/bin:/opt/wasm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
  DUNE_JOBS: PARALLELISM,
  GOFLAGS: `-p=${PARALLELISM}`,
  NPM_CONFIG_PREFIX: `${HOME}/.local`,
  PIP_BREAK_SYSTEM_PACKAGES: '1',
  NODE_EXTRA_CA_CERTS: '/usr/local/share/ca-certificates/client-ide.crt',
  REQUESTS_CA_BUNDLE: '/etc/ssl/certs/ca-certificates.crt',
};
