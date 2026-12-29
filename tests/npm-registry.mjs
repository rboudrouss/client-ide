import { NpmRegistry } from '../web/src/network/npm-registry.js';

const REGISTRY = 'https://registry.npmjs.org/';
const manifest = (fields) => ({ 'dist-tags': { latest: '2.0.0' }, versions: { '1.0.0': {}, '2.0.0': { license: 'MIT', licenseText: 'Permission is…', ...fields } } });
const PACKAGES = {
  app: manifest({ dependencies: { library: '^1' }, peerDependencies: { '@scope/tool': '*', gone: '*' }, devDependencies: { tested: '1' } }),
  library: manifest({ dependencies: { deeper: '1' } }),
  '@scope%2ftool': manifest({ dependencies: { deeper: '1' }, peerDependencies: { plugin: '1' } }),
  plugin: manifest({}),
};

let requested = [];
const registry = new NpmRegistry(async ({ url }) => {
  const name = url.slice(REGISTRY.length);
  requested.push(name);
  return PACKAGES[name] ? Response.json(PACKAGES[name], { headers: { 'content-length': '9' } }) : new Response('no', { status: 404 });
});
const installing = { method: 'GET', headers: new Headers({ 'npm-command': 'install' }) };
const ask = async (name) => {
  requested = [];
  const response = await registry.answer(REGISTRY + name, installing);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  return response;
};

let failures = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) console.log(actual);
}

const answers = (url, method, command) => registry.answers(url, { method, headers: new Headers(command && { 'npm-command': command }) });
check('only what an installation reads of a package is shortened', [
  answers(`${REGISTRY}app`, 'GET', 'install'), answers(`${REGISTRY}@scope%2ftool`, 'GET', 'ci'), answers(`${REGISTRY}app`, 'GET', 'view'),
  answers(`${REGISTRY}app`, 'GET'), answers(`${REGISTRY}app/-/app-1.0.0.tgz`, 'GET', 'install'), answers('https://example.org/app', 'GET', 'install'),
], [true, true, false, false, false, false]);

const app = await ask('app');
const { versions } = await app.json();
check('the fields of an installation are kept', versions['2.0.0'], { license: 'MIT', dependencies: { library: '^1' }, peerDependencies: { '@scope/tool': '*', gone: '*' } });
check('the length of the whole is not announced', app.headers.has('content-length'), false);
check('dependencies are read ahead, with the peers of peers', requested, ['app', 'library', '@scope%2ftool', 'gone', 'plugin']);
check('a package read ahead is not requested again', [(await ask('library')).status, ...requested], [200, 'deeper']);
check('a missing package is reported', [(await ask('gone')).status, ...requested], [404]);
process.exit(failures ? 1 : 0);
