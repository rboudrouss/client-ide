import { match, ok, strictEqual } from 'node:assert';
import { createHttpNetwork } from '../web/src/network/backend.js';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const EXTENSIONS = `<?php
echo bin2hex(openssl_encrypt('text', 'aes-256-cbc', str_repeat('k', 32), OPENSSL_RAW_DATA, str_repeat('i', 16))), "\\n";
$key = openssl_pkey_new(['private_key_bits' => 2048]);
openssl_sign('a', $signature, $key, OPENSSL_ALGO_SHA256);
echo openssl_verify('a', $signature, openssl_pkey_get_details($key)['key'], OPENSSL_ALGO_SHA256), "\\n";
$document = new DOMDocument; $document->loadXML('<a><b x="1">é</b></a>');
echo $document->getElementsByTagName('b')[0]->textContent, simplexml_load_string('<r><i>3</i></r>')->i, "\\n";
$database = new PDO('sqlite:/tmp/php/a.db'); $database->exec('create table t(a); insert into t values (4)');
echo $database->query('select a from t')->fetchColumn(), "\\n";
echo mb_strtoupper('été'), mb_strlen('été'), bin2hex(iconv('UTF-8', 'ISO-8859-1', 'é')), "\\n";
$zip = new ZipArchive; $zip->open('/tmp/php/a.zip', ZipArchive::CREATE); $zip->addFromString('f', 'content'); $zip->close();
$zip->open('/tmp/php/a.zip'); echo $zip->getFromName('f'), "\\n";
echo gzdecode(gzencode('gz')), bzdecompress(bzcompress('bz')), bcadd('1.1', '2.2', 1), strlen(sodium_crypto_generichash('a')), "\\n";
var_dump(password_verify('p', password_hash('p', PASSWORD_BCRYPT, ['cost' => 5])));
echo (new DateTime('2026-12-30 12:00', new DateTimeZone('Europe/Paris')))->format(DATE_ATOM), "\\n";
$process = proc_open(['cat'], [['pipe', 'r'], ['pipe', 'w']], $pipes, '/tmp'); fwrite($pipes[0], 'through cat'); fclose($pipes[0]);
echo stream_get_contents($pipes[1]), proc_close($process), "\\n"; exec('exit 3', $lines, $code); echo $code, shell_exec('echo $0'), "\\n";
echo posix_getpwuid(posix_getuid())['name'], getcwd(), __DIR__, "\\n";
echo number_format(1234.5, 2), ' ', 0.1 + 0.2, ' ', PHP_OS_FAMILY, ' ', 1 << 40, ' ', PHP_INT_MAX, "\\n";
echo implode(' ', glob('/etc/php85/*.ini')), ' ', finfo_file(finfo_open(FILEINFO_MIME_TYPE), '/usr/bin/php85.emulated'), "\\n";
$image = imagecreatetruecolor(100, 100); imagefilledellipse($image, 50, 50, 80, 80, imagecolorallocate($image, 255, 0, 0));
foreach (['png', 'jpeg', 'webp', 'gif'] as $format) { ob_start(); "image$format"($image); $bytes = ob_get_clean(); echo $format, imagesx(imagecreatefromstring($bytes)), ' '; }
`;
const FIBERS = `<?php
$fiber = new Fiber(function ($x) { for ($i = 0; $i < 3; $i++) $x = Fiber::suspend($x * 2); try { Fiber::suspend('last'); } finally { echo 'finally '; } });
$value = $fiber->start(1); while ($value !== 'last') { echo $value, ' '; $value = $fiber->resume($value + 1); } unset($fiber);
for ($i = 0; $i < 50; $i++) { $fiber = new Fiber(function () use (&$n) { $n++; Fiber::suspend(); $n++; }); $fiber->start(); $fiber->resume(); } echo $n;
`;
const RECURSION = `<?php
class Deep { function __get($name) { $list = [1, 2]; return usort($list, fn($a, $b) => $this->{'x' . rand()}); } }
try { (new Deep)->a; } catch (Error $error) { echo get_class($error), ': ', $error->getMessage(); }
`;
const LOG = `<?php require 'vendor/autoload.php';
$log = new Monolog\\Logger('log'); $log->pushHandler(new Monolog\\Handler\\StreamHandler('php://stdout')); $log->info('hello');
`;
const DEBUGGER = `<?php
$client = stream_socket_accept(stream_socket_server('tcp://127.0.0.1:9003'), 20);
$ask = function (string $command) use ($client) {
  static $id = 0;
  fwrite($client, $command . ' -i ' . ++$id . chr(0));
  do {
    $answer = stream_get_line($client, 65536, chr(0));
  } while (!str_contains($answer, 'transaction_id="' . $id . '"'));
  return $answer;
};
$ask('breakpoint_set -t line -f file:///tmp/php/debugged.php -n 3');
preg_match('/lineno="(\\d+)"/', $ask('run'), $line);
preg_match('/<!\\[CDATA\\[(\\d+)/', $ask('property_get -n answer'), $value);
echo $value[1], ' at ', $line[1], "\\n";
$ask('run');
`;

const { backend, certificate } = await createHttpNetwork(({ method, url, headers, body }) => fetch(url, { method, headers, body, duplex: 'half' }), { log: (error) => console.log('tls:', error.message) });
const { vm, run, check } = await startVm({ out, net: backend, certificate, packages: ['php85', 'composer'], memoryMiB: 1024 });
await vm.mount('/mnt/guest', (await import('unkernel')).nodeFs('guest'), { readOnly: true });
await check('sh /mnt/guest/native-programs post-commit', { user: 'root' });
strictEqual((await check('readlink /usr/bin/php85')).stdout, '/opt/wasm/php/php85\n');
await check('mkdir -p /tmp/php');
for (const [name, text] of Object.entries({ 'extensions.php': EXTENSIONS, 'fibers.php': FIBERS, 'recursion.php': RECURSION, 'log.php': LOG })) await check(`cat > /tmp/php/${name}`, { input: text });

const test = async (name, verify) => {
  const start = performance.now();
  await verify();
  console.log(`ok ${name} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
};
const prints = async (command, expected, code = 0) => {
  const { stdout, stderr, exitCode } = await run(`cd /tmp/php && ${command}`);
  const printed = (stdout + stderr).slice(0, 5000);
  strictEqual(exitCode, code, `${command}\n${printed}`);
  if (expected instanceof RegExp) match(printed, expected);
  else strictEqual(printed, expected);
};

await test('the version is Alpine\'s', async () => {
  const [own, real] = [await check('php85 -r "echo PHP_VERSION, PHP_BINARY, PHP_EXTENSION_DIR, php_ini_loaded_file();"'), await check('php85.emulated -r "echo PHP_VERSION, PHP_BINARY, PHP_EXTENSION_DIR, php_ini_loaded_file();"')];
  strictEqual(own.stdout, real.stdout.replace('.emulated', ''));
});
await test('extensions', () => prints('php85 extensions.php', [
  '0f29ec90f823b612f5c9b59ce4355ea8', '1', 'é3', '4', 'ÉTÉ3e9', 'content', 'gzbz3.332', 'bool(true)', '2026-12-30T12:00:00+01:00', 'through cat0', '3sh', '',
  'user/tmp/php/tmp/php', '1,234.50 0.3 Linux 1099511627776 9223372036854775807', '/etc/php85/php.ini application/x-pie-executable', 'png100 jpeg100 webp100 gif100 '].join('\n')));
await test('fibers', () => prints('php85 fibers.php', '2 6 14 finally 100'));
await test('a recursion without end is an error', () => prints('php85 recursion.php', /^Error: Maximum call stack size/));
await test('syntax errors', () => prints('echo "<?php echo 1" > bad.php; php85 -l bad.php', /Parse error: .* in bad\.php on line 2/, 255));
await test('code from the standard input', () => prints('echo "<?php echo strlen(stream_get_contents(STDIN)), PHP_EOL;" > in.php; echo four | php85 in.php; echo "<?php echo 6 * 7;" | php85', '5\n42'));
await test('HTTPS', () => prints(`php85 -r '$page = file_get_contents("https://example.com"); $curl = curl_init("https://example.com"); curl_setopt($curl, CURLOPT_RETURNTRANSFER, true); var_dump(str_contains($page, "Example Domain"), curl_exec($curl) === $page);'`, 'bool(true)\nbool(true)\n'));
await test('the server of php -S', async () => {
  await check(`mkdir -p /tmp/php/site; echo '<?php echo "served ", $_SERVER["REQUEST_URI"];' > /tmp/php/site/index.php; echo static > /tmp/php/site/a.txt`);
  await vm.exec('sh', ['-c', 'php85 -S 127.0.0.1:8000 -t /tmp/php/site > /tmp/php/server.log 2>&1 & sleep 1'], { user: 'user' });
  await prints('for path in one two a.txt; do wget -qO- http://127.0.0.1:8000/$path; done', 'served /oneserved /twostatic\n');
});
await test('an extension that only Alpine has', async () => {
  await check('apk add php85-gmp', { user: 'root' });
  await prints(`php85 -r 'echo gmp_strval(gmp_pow(2, 70));'`, '1180591620717411303424');
  await check('apk del php85-gmp', { user: 'root' });
});
await test('Xdebug, when it is asked for', async () => {
  await prints('php85 -m | grep -ci xdebug; for asked in -dxdebug.mode=debug -dzend_extension=xdebug.so; do php85 $asked -m | grep -ci xdebug; done', '0\n2\n2\n', 0);
  await check('cat > /tmp/php/debugged.php; cat > /tmp/php/debugger.php <<"END"\n' + DEBUGGER + 'END', { input: '<?php\n$answer = 6 * 7;\necho $answer;\n' });
  await prints('{ php85 debugger.php & }; sleep 1; XDEBUG_MODE=debug php85 -dxdebug.start_with_request=yes debugged.php; wait', '42 at 3\n42');
  await prints(`XDEBUG_MODE=coverage php85 -r 'xdebug_start_code_coverage(); include "debugged.php"; echo json_encode(xdebug_get_code_coverage()["/tmp/php/debugged.php"]);'`, '42{"2":1,"3":1,"4":1}');
});
await test('Composer', () => prints('composer require -n --no-progress monolog/monolog && php85 log.php', /log\.INFO: hello/));
await test('speed', async () => {
  await check(`cat > /tmp/php/speed.php`, { input: '<?php function f($n) { return $n < 2 ? $n : f($n - 1) + f($n - 2); } f(25); $start = hrtime(true); f(27); echo hrtime(true) - $start;' });
  const [own, emulated] = [Number((await check('php85 /tmp/php/speed.php')).stdout), Number((await check('php85.emulated /tmp/php/speed.php')).stdout)];
  ok(own < emulated / 2, `${own} ns, ${emulated} emulated`);
});
process.exit(0);
