const PACKUMENT = /^https:\/\/registry\.npmjs\.org\/(@[^/]+(\/|%2f))?[^/%]+$/i;
const INSTALLING = new Set(['install', 'ci', 'update', 'exec', 'init', 'dedupe']);
const DESCRIPTIVE = new Set([
  'author', 'browser', 'bugs', 'contributors', 'description', 'devDependencies', 'directories', 'exports', 'gitHead', 'homepage', 'imports', 'keywords', 'licenseText',
  'maintainers', 'readme', 'readmeFilename', 'repository', 'types', 'typesPublisherContentHash', 'typesVersions', 'typings', 'users',
  '_nodeVersion', '_npmOperationalInternal', '_npmUser', '_npmVersion',
]);
const LIFETIME = 300_000;

const addressOf = (name) => `https://registry.npmjs.org/${name.replace('/', '%2f')}`;
const withoutDescriptions = (object) => Object.fromEntries(Object.entries(object).filter(([key]) => !DESCRIPTIVE.has(key)));

export function neededToInstall({ versions = {}, ...packument }) {
  return {
    ...withoutDescriptions(packument),
    versions: Object.fromEntries(Object.entries(versions).map(([version, manifest]) => [version, withoutDescriptions(manifest)])),
  };
}

const latestOf = ({ versions = {}, 'dist-tags': tags = {} }) => versions[tags.latest] ?? {};

export class NpmRegistry {
  #fetch;
  #requested = new Set();
  #ahead = new Map();

  constructor(fetch) {
    this.#fetch = fetch;
  }

  answers(url, { method, headers }) {
    return method === 'GET' && INSTALLING.has(headers.get('npm-command')) && PACKUMENT.test(url);
  }

  async answer(url, request) {
    this.#requested.add(url);
    const ahead = this.#ahead.get(url);
    this.#ahead.delete(url);
    const { response, manifest } = await (ahead ?? this.#read(url, request)).catch(() => this.#read(url, request));
    const { dependencies, optionalDependencies, peerDependencies } = manifest;
    this.#readAhead({ ...dependencies, ...optionalDependencies }, request);
    this.#readPeersAhead(peerDependencies, request);
    return response;
  }

  async #read(url, request) {
    const response = await this.#fetch({ url, ...request });
    if (!response.ok) return { response, manifest: {} };
    const packument = await response.json();
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return { response: new Response(JSON.stringify(neededToInstall(packument)), { headers }), manifest: latestOf(packument) };
  }

  #readAhead(dependencies, request) {
    const addresses = Object.keys(dependencies ?? {}).map(addressOf).filter((address) => !this.#requested.has(address));
    return addresses.map((address) => {
      this.#requested.add(address);
      const reading = this.#read(address, request);
      reading.catch(() => this.#ahead.delete(address));
      this.#ahead.set(address, reading);
      setTimeout(() => this.#ahead.delete(address), LIFETIME);
      return reading;
    });
  }

  #readPeersAhead(dependencies, request) {
    for (const reading of this.#readAhead(dependencies, request)) {
      reading.then(({ manifest }) => this.#readPeersAhead(manifest.peerDependencies, request)).catch(() => {});
    }
  }
}
