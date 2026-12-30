import { createHttpNetwork } from '../web/src/network/backend.js';
import { CERTIFICATE } from '../web/src/network/trust.js';
import { startVm } from '../vm/vm.mjs';

const GROUPS = {
  http: [['curl', 'wget', 'python3', 'git'], [
    ['curl -sS http://test.example/a', /"url":"http:\/\/test.example\/a"/],
    ['curl -sS https://test.example/a', /"url":"https:\/\/test.example\/a"/],
    ['curl -sS -d "some data" https://test.example/post https://test.example/again', /"body":"some data".*"body":"some data"/s],
    ['curl -sS https://test.example/big | tr -d a | wc -c && curl -sS https://test.example/big | wc -c', /^0\n20000000\n$/],
    ['curl -sS https://test.example/compressed | wc -c && curl -sSI https://test.example/compressed', /^1000\n(?!.*content-length)/s],
    ['curl -sS -X POST https://test.example/empty https://test.example/a', /"method":"POST"/],
    ['cd /tmp && curl -sS https://test.example/big | head -c 5000000 > big && curl -sS -T big https://test.example/up | wc -c && curl -sSfO https://test.example/big && wc -c < big', /^50000\d\d\n20000000\n$/],
    ['curl --version', /^curl .*OpenSSL.*HTTPS/s],
    ['curl -sS http://127.0.0.1:1 2>&1 || true', /Could not connect/],
    ['wget -qO- https://test.example/a', /test.example/],
    [`/usr/bin/python3 -c 'import urllib.request as r; print(r.urlopen("https://test.example/py").read())'`, /test.example\/py/],
    ['cd /tmp && git clone -q --depth 1 https://github.com/rboudrouss/C_of_ocaml.git && ls C_of_ocaml', /README/],
  ]],
  pip: [['py3-pip'], [['/usr/bin/pip install -q --target /tmp/p six && ls /tmp/p', /six/]]],
  npm: [['npm'], [['mkdir -p /tmp/n && cd /tmp/n && npm install --silent left-pad && ls node_modules', /left-pad/]]],
  go: [[], [['mkdir -p /tmp/g && cd /tmp/g && go mod init g 2> /dev/null; go get rsc.io/quote@v1.5.2 2>&1', /added rsc.io\/quote/]]],
  cargo: [['cargo'], [['cargo init -q --name c /tmp/c && cd /tmp/c && cargo add -q itoa && cargo fetch 2>&1 && ls ~/.cargo/registry/cache/*', /itoa/]]],
};

const [out, group = 'http'] = process.argv.slice(2);
const [packages, commands] = GROUPS[group];
const requests = [];
const answer = async ({ method, url, headers, body }) => {
  requests.push(url);
  const { hostname, pathname } = new URL(url);
  if (hostname !== 'test.example') return fetch(url, { method, body, headers: ['accept', 'content-type', 'range', 'git-protocol'].flatMap((name) => (headers.has(name) ? [[name, headers.get(name)]] : [])) });
  if (pathname === '/big') return new Response(new Uint8Array(20_000_000).fill(97));
  if (pathname === '/compressed') return Object.defineProperty(new Response(method === 'HEAD' ? null : 'a'.repeat(1000), { headers: { 'content-length': '20' } }), 'type', { value: 'cors' });
  if (pathname === '/empty') return new Response(null);
  return Response.json({ method, url, body: body && new TextDecoder().decode(body) });
};
const { backend, certificate } = await createHttpNetwork(answer, { log: (error) => console.log('tls:', error.message) });
const { vm, run } = await startVm({ out, net: backend, certificate, packages, memoryMiB: 4096 });
if (packages.includes('curl')) await run('ln -sf /opt/wasm/bin/curl /usr/bin/curl', { user: 'root' });

let failures = 0;
const test = async (command, expected) => {
  const { stdout, stderr, exitCode, ms } = await run(command, { env: { NODE_EXTRA_CA_CERTS: CERTIFICATE } });
  const ok = exitCode === 0 && expected.test(stdout);
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${command.slice(0, 100)} (${(ms / 1000).toFixed(2)} s)`);
  if (!ok) console.log(exitCode, stdout.slice(-600), stderr.slice(-1200));
};
for (const [command, expected] of commands) await test(command, expected);
await vm.stop();
process.exit(failures ? 1 : 0);
