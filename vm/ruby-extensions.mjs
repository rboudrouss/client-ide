import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { nodeFs } from 'unkernel';
import { createHttpNetwork } from '../web/src/network/backend.js';
import { startVm } from './vm.mjs';

const [out, list] = process.argv.slice(2);
const FORBIDDEN_TO_FETCH = ['connection', 'keep-alive', 'host', 'transfer-encoding'];
const LANGUAGE_SERVER = 'ruby-lsp:0.26.11';
const sdk = join(out, 'sdk/ruby');
const gems = readFileSync(list, 'utf8').trim().split('\n').map((line) => line.replace(' ', ':'));

for (const name of ['extensions', 'language-server-gems']) rmSync(join(sdk, name), { recursive: true, force: true });
const answer = ({ method, url, headers, body }) => {
  const kept = new Headers(headers);
  for (const name of FORBIDDEN_TO_FETCH) kept.delete(name);
  return fetch(url, { method, headers: kept, body, duplex: 'half' });
};
const { backend, certificate } = await createHttpNetwork(answer);
const { vm, check } = await startVm({ out, net: backend, certificate, packages: ['ruby', 'ruby-bundler', 'make', 'nodejs'], memoryMiB: 2048 });
await vm.mount('/mnt/guest', nodeFs('guest'), { readOnly: true });
await vm.mount('/mnt/sdk', nodeFs(sdk));
await check('sh /mnt/guest/native-programs post-commit; for name in wasm-cc wasm-c++; do ln -s /opt/wasm/sdk/bin/$name /usr/local/bin/$name; done', { user: 'root' });
await check(`
  export GEM_HOME=/tmp/gems
  gem install --no-document mini_portile2 rake >&2
  echo '${gems.join('\n')}' | xargs -P 3 -n 1 gem install --no-document --ignore-dependencies >&2
`);
await check(`
  cd /tmp/gems/extensions/*/*
  rm -f */mkmf.log */gem_make.out
  strip */*.so */*/*.so
  cp -r . /mnt/sdk/extensions
`, { user: 'root' });
await check(`
  export GEM_HOME=/tmp/language-server-gems
  gem install --no-document ${LANGUAGE_SERVER} >&2
  cd $GEM_HOME
  rm -rf bin build_info cache doc plugins gems/*/ext gems/prism-*/include gems/prism-*/src
  echo 'source "https://rubygems.org"' > Gemfile
  bundle lock
`);
await check('cp -r /tmp/language-server-gems /mnt/sdk', { user: 'root' });
await vm.stop();
process.exit(0);
