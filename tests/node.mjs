import { deepStrictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { openIde } from './browser.mjs';

const { page, test, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });

const run = async (command, input) => {
  const { stdout, stderr, exitCode } = await inGuest(`export HOME=/home/user PATH=/opt/wasm/bin:$PATH; mkdir -p /tmp/node; cd /tmp/node; ${command}`, input);
  return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode };
};
const prints = async (command, expected, input) => {
  const { stdout, stderr, exitCode } = await run(command, input);
  deepStrictEqual({ stdout, stderr, exitCode }, { stdout: expected, stderr: '', exitCode: 0 });
};
const script = async (name, source) => {
  await run(`cat > ${name}`, source);
  return name;
};

await test('the guest starts', guestReady);
await test('node runs in the browser', () => prints('node -p process.execPath', '/opt/wasm/bin/node'));
await test('it can run on Linux instead', () => prints('CLIENT_IDE_NODE=linux node -p process.execPath', '/usr/bin/node'));
await test('options without an equivalent run on Linux', () => prints('node --check /dev/null && echo fine', 'fine'));
await test('programs cannot read the storage of the site', () => prints('node -p "[typeof indexedDB, typeof caches, typeof Worker, Function(\'return typeof indexedDB\')()].join()"', 'undefined,undefined,undefined,undefined'));
await test('functions made of text see what Node provides', () => prints('node -p "new Function(\'a\', \'return [a, process.argv.length, typeof Buffer, typeof global].join()\')(1)"', '1,1,function,object'));
await test('arguments, the environment and exit codes', async () => {
  const { stdout, exitCode } = await run('A=b node -e "console.log(process.argv.slice(1).join(), process.env.A); process.exitCode = 4" x "y z"');
  deepStrictEqual([stdout, exitCode], ['x,y z b', 4]);
});
await test('an uncaught error', async () => {
  const { stderr, exitCode } = await run('node -e "throw new TypeError(\'oh\')"');
  deepStrictEqual([stderr.split('\n')[0], exitCode], ['TypeError: oh', 1]);
});
await test('the input is read at once or as it comes', async () => {
  await prints('node -p "require(\'fs\').readFileSync(0, \'utf8\').length"', '5', 'hello');
  await prints(`node ${await script('upper.js', "process.stdin.on('data', (data) => process.stdout.write(String(data).toUpperCase()))")}`, 'HELLO', 'hello');
  await prints('node', '3', 'console.log(1 + 2)');
});
await test('ES modules, with await, and TypeScript', async () => {
  await script('value.ts', 'enum Kind { Leaf = 7 }\nexport const value: number = await Promise.resolve(Kind.Leaf);');
  await script('text.cjs', "module.exports = { text: 'from CommonJS' };");
  await prints(`node ${await script('main.mjs', "import { value } from './value.ts';\nimport { text } from './text.cjs';\nconst { default: fs } = await import('node:fs');\nconsole.log(value, text, typeof fs.statSync, import.meta.filename);")}`, '7 from CommonJS function /tmp/node/main.mjs');
});
await test('modules are loaded by functions a program can replace', async () => {
  await prints(`node ${await script('hooks.js', `
    const Module = require('module');
    const { _load, _resolveFilename } = Module;
    const { _compile } = Module.prototype;
    Module._load = (request, ...rest) => (request === 'invented' ? 'loaded' : _load(request, ...rest));
    Module._resolveFilename = (request, ...rest) => _resolveFilename(request === 'renamed' ? './text.cjs' : request, ...rest);
    Module.prototype._compile = function (source, filename) { return _compile.call(this, source.replace('CommonJS', 'a hook'), filename); };
    console.log(require('invented'), require('renamed').text, require.resolve('./text.cjs', { paths: [__dirname] }), require.resolve('fs'));
  `)}`, 'loaded from a hook /tmp/node/text.cjs fs');
});
await test('hooks resolve and load modules in its place', async () => {
  await prints(`node ${await script('register-hooks.mjs', `
    import { registerHooks } from 'node:module';
    import { fileURLToPath } from 'node:url';
    const seen = [];
    const hooks = registerHooks({
      resolve(specifier, context, next) {
        if (specifier.startsWith('made:')) return { url: specifier, format: 'module', shortCircuit: true };
        const found = next(specifier === 'renamed' ? './text.cjs' : specifier);
        seen.push([context.parentURL.split('/').pop(), found.url.split('/').pop()].join('>'));
        return found;
      },
      load(url, context, next) {
        if (url.startsWith('made:')) return { source: \`import { sep } from 'path'; export default '\${url.slice(5)}' + sep\`, format: 'module', shortCircuit: true };
        const { source, format } = next(url, context);
        return { format, source: String(source).replace('CommonJS', format + ' of a hook') };
      },
    });
    registerHooks({ resolve: (specifier, context, next) => next(specifier.replace('MADE', 'made')) });
    console.log((await import('MADE:up')).default, (await import('renamed')).default.text, (await import('data:text/javascript,export default 6 * 7')).default);
    hooks.deregister();
    console.log(await import('made:again').catch(({ code }) => code), seen.join(' '), fileURLToPath(import.meta.resolve('./text.cjs')));
  `)}`, 'up/ from commonjs of a hook 42\nERR_UNSUPPORTED_ESM_URL_SCHEME made:up>node:path register-hooks.mjs>text.cjs register-hooks.mjs>javascript,export default 6 * 7 /tmp/node/text.cjs');
});
await test('programs, threads and other Node processes', async () => {
  await prints(`node ${await script('children.mjs', `
    import { execFileSync, fork, spawn } from 'node:child_process';
    import { once } from 'node:events';
    import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
    if (process.argv[2] === 'child') process.once('message', (message) => { process.send(message * 2); process.disconnect(); });
    else if (!isMainThread) parentPort.postMessage(workerData + 1);
    else {
      console.log(String(execFileSync('uname', ['-m'])).trim());
      console.log((await once(spawn('sh', ['-c', 'cat; exit 3'], { stdio: ['ignore', 'inherit', 'inherit'] }), 'exit'))[0]);
      const { stdio } = spawn('sh', ['-c', 'read line <&3; echo "$line back" >&3'], { stdio: ['ignore', 'inherit', 'inherit', 'pipe'] });
      stdio[3].write('there and\\n');
      console.log(String((await once(stdio[3], 'data'))[0]).trim());
      console.log((await once(new Worker(new URL(import.meta.url), { workerData: 1 }), 'message'))[0]);
      const child = fork(import.meta.filename, ['child']);
      child.send(21);
      console.log((await once(child, 'message'))[0]);
    }
  `)}`, 'aarch64\n3\nthere and back\n2\n42');
});
await test('ports keep a program alive until they are closed', async () => {
  await prints(`node ${await script('ports.mjs', `
    import { isMainThread, MessageChannel, parentPort, Worker, workerData } from 'node:worker_threads';
    if (isMainThread) {
      const { port1, port2 } = new MessageChannel();
      port1.on('message', (message) => { console.log(message); port1.close(); });
      new Worker(new URL(import.meta.url), { workerData: port2, transferList: [port2] }).unref();
    } else {
      setTimeout(() => workerData.postMessage('late'), 300);
    }
  `)}`, 'late');
});
await test('a child that is not waited for does not keep a program alive', async () => {
  await script('unref.js', 'const child = require("node:child_process").spawn("cat"); child.stdout.on("data", (text) => { console.log(String(text)); child.unref(); child.stdin.unref?.(); child.stdout.unref(); child.stderr.unref(); }); child.stdin.write("read");');
  await prints('timeout 5 node unref.js', 'read');
  await prints('pidof cat || echo ended', 'ended');
  await script('ref.js', 'const child = require("node:child_process").spawn("sh", ["-c", "sleep 0.3; echo late"]); child.stdout.on("data", (text) => console.log(String(text).trim())); child.unref(); child.stdout.unref(); child.ref();');
  await prints('timeout 5 node ref.js', 'late');
});
await test('a server and signals', async () => {
  const server = await script('server.mjs', `
    import { createServer } from 'node:http';
    const server = createServer((request, response) => response.end('you asked ' + request.url)).listen(4322, () => console.log('ready'));
    process.on('SIGTERM', () => server.close(() => process.exit(7)));
  `);
  await prints(`mkfifo ready; node ${server} > ready & read line < ready; echo $line; wget -qO- localhost:4322/x; echo; kill $!; wait $!; echo $?`, 'ready\nyou asked /x\n7');
});
await test('npm installs packages, and their programs run', async () => {
  const { exitCode, stderr } = await run('npm init -y && npm install --no-audit --no-fund typescript@5.9.3 prettier@3.10.3 eslint@9');
  if (exitCode !== 0) throw new Error(stderr);
  await script('wrong.ts', 'const a:   string = 3');
  deepStrictEqual(await run('npx tsc --noEmit wrong.ts'), { stdout: "wrong.ts(1,7): error TS2322: Type 'number' is not assignable to type 'string'.", stderr: '', exitCode: 2 });
  await prints('npx prettier wrong.ts', 'const a: string = 3;');
  await script('eslint.config.js', "module.exports = [{ rules: { 'no-undef': 'error' } }];");
  const { stdout } = await run(`npx eslint ${await script('undefined.js', 'missing();')}`);
  if (!stdout.includes("'missing' is not defined")) throw new Error(stdout);
});
await test('one in Rust runs in the browser when it exists in WebAssembly', async () => {
  const installed = await inGuest('mkdir -p /tmp/rust && cd /tmp/rust && echo "{}" > package.json && npm install --no-audit --no-fund rolldown@1.6.0 lightningcss@1.33.0');
  if (installed.exitCode !== 0) throw new Error(installed.stderr);
  await inGuest('cat > /tmp/rust/bundle.mjs', `
    import { writeFileSync } from 'node:fs';
    import lightningcss, { transform } from 'lightningcss';
    import { rolldown } from 'rolldown';
    writeFileSync('one.js', 'export const one = 1, two = 2;');
    writeFileSync('main.js', 'import { one } from "./one.js"; console.log(one);');
    const bundle = await rolldown({ input: './main.js' });
    const { output: [{ code }] } = await bundle.generate({ minify: true });
    await bundle.close();
    console.log(code.includes('two'), code.includes('console.log'));
    console.log(String(transform({ filename: 'a.css', code: Buffer.from('a { color: rgba(1, 2, 3, .5) }'), minify: true }).code), process.execPath);
  `);
  await prints('cd /tmp/rust && node bundle.mjs', 'false true\na{color:#01020380} /opt/wasm/bin/node');
});
await test('a server killed by a signal leaves its port', async () => {
  const server = 'require("node:http").createServer((_, response) => response.end("served")).listen(4321, () => console.log("ready"))';
  for (let i = 0; i < 2; i++) {
    await prints(`rm -f /tmp/ready; (node -e '${server}' > /tmp/ready 2>&1 &); until grep -q . /tmp/ready; do sleep 0.05; done; cat /tmp/ready; wget -qO- http://localhost:4321; pkill -INT -x node; until ! pidof node > /dev/null; do sleep 0.05; done; sleep 0.2`, 'ready\nserved');
  }
});
await test('a package with native code runs on Linux', async () => {
  await run('npm install --no-audit --no-fund rollup@4');
  const { stdout } = await run(`npx rollup ${await script('entry.mjs', 'const unused = 1; console.log(2);')}`);
  deepStrictEqual(stdout, 'console.log(2);');
});
await test('the terminal asks and answers', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await script('ask.js', `
    const { stdin: input, stdout: output } = process;
    const terminal = require('readline').createInterface({ input, output });
    terminal.question('name? ', (name) => {
      require('fs').writeFileSync('answer', [name, input.isTTY, output.columns > 20].join());
      terminal.close();
    });
    require('fs').writeFileSync('asked', '');
  `);
  await page.keyboard.type('node /tmp/node/ask.js\n');
  await prints('until [ -e ~/project/asked ]; do sleep 0.1; done', '');
  await page.keyboard.type('bob\n');
  await prints('until [ -s ~/project/answer ]; do sleep 0.1; done; cat ~/project/answer', 'bob,true,true');
});
await test('errors point at the file, and only at it', async () => {
  await prints(`node ${await script('lines.js', `
    function fail() { throw new Error('here'); }
    try { fail(); } catch ({ stack }) { console.log(stack.split('\\n').slice(1).map((line) => line.trim()).join('|')); }
    const { prepareStackTrace } = Error;
    Error.prepareStackTrace = (_, frames) => frames.map((frame) => frame.getFileName());
    console.log(new Error().stack.join());
    Error.prepareStackTrace = prepareStackTrace;
  `)}`, 'at fail (/tmp/node/lines.js:2:29)|at Object.<anonymous> (/tmp/node/lines.js:3:11)\n/tmp/node/lines.js');
});
await test('code runs in a context', () => prints(`node -e "
  const { createContext, isContext, runInContext, runInNewContext, Script } = require('vm');
  const context = createContext({ a: 1 });
  console.log(runInContext('var b = a + 1; this.c = 3; b', context), context.b, context.c, isContext(context), runInContext('globalThis.a', context), runInNewContext('typeof process + d', { d: 4 }));
  console.log(new Script('({ next(x) { return x + a } })').runInContext(context).next(4));
"`, '2 2 3 true 1 undefined4\n5'));
await test('a program which is not there', () => prints(`node -e "
  const child = require('child_process').spawn('nowhere', ['x']);
  for (const name of ['error', 'close', 'exit']) child.on(name, (value) => console.log(name, value.message ?? value));
  require('child_process').execFile('nowhere', ({ code }) => { console.log(code); process.on('exit', () => { process.exitCode = 0; }); process.exitCode = 5; });
"`, 'error spawn nowhere ENOENT\nENOENT\nclose -2'));
await test('the outputs stay open, consoles can be extended', () => prints(`node -e "
  const { PassThrough } = require('stream');
  class Kept extends console.Console { text = ''; constructor(output) { super(output); output.on('data', (data) => { this.text += data; }); } log(...args) { super.log('>', ...args); } }
  const kept = new Kept(new PassThrough());
  kept.group('a'); kept.warn({ b: 1 });
  const piped = new PassThrough(); piped.pipe(process.stdout); piped.end('piped,');
  setTimeout(() => console.log(JSON.stringify(kept.text), kept instanceof console.Console), 10);
"`, 'piped,"a\\n  { b: 1 }\\n" true'));
await test('arguments, patterns and values as Node has them', async () => {
  await run('mkdir -p globbed/deep; touch globbed/a.js globbed/deep/b.js globbed/c.ts');
  await prints(`node -e "
    const { values, positionals } = require('util').parseArgs({ args: ['-v', '--name=x', 'file'], options: { verbose: { type: 'boolean', short: 'v' }, name: { type: 'string' } }, allowPositionals: true });
    const { deserialize, serialize } = require('v8');
    console.log(JSON.stringify(values), positionals.join(), require('fs').globSync('globbed/**/*.js').sort().join(), deserialize(serialize(new Map([[1, { a: 2n }]]))).get(1).a);
  "`, '{"verbose":true,"name":"x"} file globbed/a.js,globbed/deep/b.js 2n');
});
await test('hashes, keys and compression as Node computes them', async () => {
  const file = new URL('node/codecs.cjs', import.meta.url);
  const input = gzipSync('x'.repeat(1e6)).toString('base64');
  await prints(`node ${await script('codecs.cjs', readFileSync(file, 'utf8'))}`, execFileSync(process.execPath, [file.pathname], { input, encoding: 'utf8' }).trim(), input);
});
await test('keys sign, encrypt and are exchanged', async () => {
  const { exitCode, stderr } = await run('mkdir -p /tmp/keys && cd /tmp/keys && npm init -y && npm install --no-audit --no-fund jsonwebtoken@9 jose@6');
  deepStrictEqual([exitCode, stderr], [0, '']);
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { format: 'pem', type: 'spki' }, privateKeyEncoding: { format: 'pem', type: 'pkcs8' } });
  await script('/tmp/keys/tokens.mjs', `
    import { createCipheriv, createDecipheriv, createPrivateKey, generateKeyPairSync, randomBytes } from 'node:crypto';
    import { SignJWT, jwtVerify } from 'jose';
    import tokens from 'jsonwebtoken';
    const { publicKey, privateKey } = ${JSON.stringify(pair)};
    const read = [];
    for (const algorithm of ['RS256', 'PS384']) read.push(tokens.verify(tokens.sign({ algorithm }, privateKey, { algorithm }), publicKey).algorithm);
    const curve = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    read.push(tokens.verify(tokens.sign({ algorithm: 'ES256' }, curve.privateKey, { algorithm: 'ES256' }), curve.publicKey).algorithm);
    const signed = await new SignJWT({ by: 'jose' }).setProtectedHeader({ alg: 'HS256' }).sign(randomBytes(32).fill(1));
    read.push((await jwtVerify(signed, new Uint8Array(32).fill(1))).payload.by);
    const [key, vector] = [randomBytes(32), randomBytes(12)];
    const cipher = createCipheriv('aes-256-gcm', key, vector);
    const secret = Buffer.concat([cipher.update('a secret'), cipher.final()]);
    read.push(createDecipheriv('aes-256-gcm', key, vector).setAuthTag(cipher.getAuthTag()).update(secret, null, 'utf8'));
    read.push(createPrivateKey(privateKey).asymmetricKeyDetails.modulusLength);
    console.log(read.join(' '));
  `);
  await prints('node /tmp/keys/tokens.mjs', 'RS256 PS384 ES256 jose a secret 2048');
});
await test('SQLite and its packages share a database, with Linux too', async () => {
  const { exitCode } = await run('mkdir -p /tmp/bases && cd /tmp/bases && npm init -y && npm install --no-audit --no-fund better-sqlite3@12 sqlite3@6');
  deepStrictEqual(exitCode, 0);
  await script('/tmp/bases/write.mjs', `
    import { DatabaseSync } from 'node:sqlite';
    import Database from 'better-sqlite3';
    import sqlite3 from 'sqlite3';
    const [first, second] = [new DatabaseSync('all.db'), new Database('all.db')];
    first.exec('create table names(name text primary key)');
    second.function('shout', (text) => text.toUpperCase());
    second.transaction((names) => { for (const name of names) second.prepare('insert into names values(shout(?))').run(name); })(['a', 'b']);
    const third = new sqlite3.Database('all.db');
    third.run('insert into names values(?)', 'c', function () {
      console.log(process.execPath, this.changes, first.prepare('select group_concat(name) names from names').get().names);
      third.close();
    });
  `);
  await prints('cd /tmp/bases && node write.mjs', '/opt/wasm/bin/node 1 A,B,c');
  await prints(`cd /tmp/bases && python3 -c "import sqlite3; print(sqlite3.connect('all.db').execute('select count(*) from names').fetchone())"`, '(3,)');
});
await test('node:test and its runner', async () => {
  await script('sums.test.mjs', `
    import assert from 'node:assert/strict';
    import { beforeEach, describe, it, mock, test } from 'node:test';
    describe('sums', () => {
      let count = 0;
      beforeEach(() => { count++; });
      it('one', () => assert.equal(count, 1));
      it('is wrong', () => assert.equal(count, 1));
      it.skip('later', () => {});
    });
    test('mocked', (t) => {
      const called = mock.fn((a) => a + 1);
      t.mock.timers.enable({ apis: ['setTimeout'] });
      setTimeout(called, 1000, 2);
      t.mock.timers.tick(1000);
      assert.equal(called.mock.calls[0].result, 3);
    });
  `);
  const { stdout, exitCode } = await run('node --test --test-reporter=tap sums.test.mjs');
  deepStrictEqual([stdout.match(/^ *(not )?ok .*/gm).map((line) => line.trim()), exitCode], [['ok 1 - one', 'not ok 2 - is wrong', 'ok 3 - later # SKIP', 'not ok 1 - sums', 'ok 2 - mocked'], 1]);
  const { stdout: chosen } = await run('node --test --test-reporter=dot --test-name-pattern=mocked sums.test.mjs; echo $?');
  deepStrictEqual(chosen.split('\n').at(-1), '0');
});
await finish();
