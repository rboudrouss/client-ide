import { match, ok, strictEqual } from 'node:assert';
import { createHttpNetwork } from '../web/src/network/backend.js';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const FORBIDDEN_TO_FETCH = ['connection', 'keep-alive', 'host', 'transfer-encoding'];
const LIBRARIES = `
require "openssl"; require "psych"; require "json"; require "zlib"; require "socket"; require "ripper"; require "date"; require "digest"; require "io/console"; require "etc"; require "objspace"
puts OpenSSL::Digest::SHA256.hexdigest("a")[0, 8], { "a" => [1, nil] }.to_yaml.inspect, JSON.parse('{"a":[1.5,"é"]}'), Zlib.gunzip(Zlib.gzip("gz"))
puts Date.new(2026, 12, 30).next_month, Digest::MD5.hexdigest("a")[0, 8], Ripper.sexp("1+1").size, Etc.getpwuid.name, 2**100, "été".upcase, "é".encode("ISO-8859-1").bytes.inspect
key = OpenSSL::PKey::RSA.new(2048); puts key.verify("SHA256", key.sign("SHA256", "a"), "a")
`;
const GARBAGE = `
kept = []
400_000.times { |i| kept << "s#{i}" * 3; kept.shift if kept.size > 1000 }
puts kept.all? { |text| text =~ /\\As\\d+/ }, GC.count > 10
def tree(depth) = depth.zero? ? [] : [tree(depth - 1), tree(depth - 1)]
def count(node) = 1 + node.sum { |child| count(child) }
puts count(tree(17))
GC.stress = true
puts [3, 1, 2].map { |n| [n.to_s * 2, { n => "v#{n}" }] }.sort.inspect
`;
const CONCURRENCY = `
$stdout.sync = true
fiber = Fiber.new { |x| 3.times { x = Fiber.yield(x * 2) }; :end }
p 4.times.map { |i| fiber.resume(i) }
5000.times { Fiber.new { Fiber.yield }.resume }
numbers = [1, 2, 3].each; p numbers.next, numbers.next
p Fiber.new { [1].each { [2].each { Fiber.yield :nested } } }.resume
queue = Queue.new; workers = 4.times.map { |i| Thread.new { sleep 0.01; queue << i } }; workers.each(&:join); p queue.size
mutex = Mutex.new; total = 0; 8.times.map { Thread.new { 500.times { mutex.synchronize { total += 1 } } } }.each(&:join); p total
require "timeout"; begin; Timeout.timeout(0.1) { sleep }; rescue Timeout::Error => error; p error.class; end
trap(:USR1) { puts "trapped" }; Process.kill(:USR1, $$); sleep 0.1
def deep = [1].each { deep }
begin; deep; rescue SystemStackError => error; p error.message; end
def nest(depth) = depth.zero? ? throw(:done, depth) : [1].each { nest(depth - 1) }
p catch(:done) { nest(3000) }
catch(:done) { [1].each { throw :done } }; begin; raise "a"; rescue => error; p error.backtrace.size; ensure; puts "ensured"; end
`;
const PROCESSES = `
require "open3"; require "pty"
p \`echo shell\`, $?.exitstatus, system("exit 4"), $?.exitstatus, system("nothing"), $?.exitstatus
p Open3.capture3("cat; echo error >&2; exit 3", stdin_data: "in").first(2)
p IO.popen({ "A" => "1" }, "echo $A; pwd; umask", chdir: "/usr", umask: 077, &:read)
p IO.popen(["cat"], "r+") { |io| io << "both"; io.close_write; io.read }
Process.wait spawn("echo swapped >&2; echo out", 1 => 2, 2 => 1)
begin; \`nothing\`; rescue => error; p error.class; end
child = spawn("sleep 10", pgroup: true); Process.kill(:TERM, child); p Process.wait2(child).last.termsig
p PTY.spawn("tty; test -t 0 && echo terminal") { |reader, _| break (reader.readline + reader.readline).gsub(/\\d+\\r/, "N") }
p Process.respond_to?(:fork)
exec "echo", "replaced"
`;
const NETWORK = `
require "socket"; require "net/http"
server = TCPServer.new("127.0.0.1", 4567)
Thread.new { loop { client = server.accept; nil until client.gets == "\\r\\n"; client.write "HTTP/1.1 200 OK\\r\\nContent-Length: 2\\r\\nConnection: close\\r\\n\\r\\nhi"; client.close } }
puts Net::HTTP.get(URI("http://localhost:4567/")), \`curl -s http://127.0.0.1:4567/\`
puts Net::HTTP.get(URI("https://example.com/")).include?("Example Domain")
UNIXServer.open("/tmp/ruby/socket") { |local| UNIXSocket.open("/tmp/ruby/socket") { |a| b = local.accept; a.puts "unix"; puts b.gets } }
`;
const SPEC = `describe Array do
  20.times { |i| it("has #{i}") { expect([i]).to include(i) } }
end
`;
const SITE = `require "sinatra"
set :port, 4568
get("/hello/:name") { |name| "hello #{name}" }
`;
const POINT = `struct point { double x, y; };
int counter = 7;
struct point moved(struct point p, double by) { p.x += by; p.y += by; return p; }
double apply(double (*f)(double, long long, struct point), double x) { struct point p = { 1, 2 }; return f(x, 1LL << 40, p); }
`;
const FOREIGN = `
require "ffi"; require "fiddle"; require "socket"
libc = Fiddle.dlopen(nil)
p Fiddle::Function.new(libc["strlen"], [Fiddle::TYPE_VOIDP], Fiddle::TYPE_INT).call("hello")
smaller = Fiddle::Closure::BlockCaller.new(Fiddle::TYPE_INT, [Fiddle::TYPE_VOIDP, Fiddle::TYPE_VOIDP]) { |a, b| a[0] <=> b[0] }
text = Fiddle::Pointer["hello world".dup]
Fiddle::Function.new(libc["qsort"], [Fiddle::TYPE_VOIDP, Fiddle::TYPE_INT, Fiddle::TYPE_INT, Fiddle::TYPE_VOIDP], Fiddle::TYPE_VOID).call(text, 11, 1, smaller)
p text[0, 11]
module C
  extend FFI::Library
  ffi_lib FFI::Library::LIBC
  attach_function :snprintf, [:pointer, :size_t, :string, :varargs], :int
end
written = FFI::MemoryPointer.new(100)
C.snprintf(written, 100, "%d %s %.2f %lld", :int, 3, :string, "a", :double, 1.5, :long_long, 2**40)
p written.read_string
class Point < FFI::Struct; layout :x, :double, :y, :double; end
module Points
  extend FFI::Library
  ffi_lib "/tmp/ruby/point.so"
  attach_function :moved, [Point.by_value, :double], Point.by_value
  callback :applied, [:double, :long_long, Point.by_value], :double
  attach_function :apply, [:applied, :double], :double
  attach_variable :counter, :int
end
point = Point.new; point[:x] = 1; point[:y] = 2
moved = Thread.new { Points.moved(point, 0.5) }.value
p [moved[:x], moved[:y]], Points.apply(proc { |x, long, own| x + long + own[:x] + own[:y] }, 0.5), Points.counter
begin; Fiddle.dlopen("libnothing.so"); rescue Fiddle::DLError => error; puts error.message[/libnothing.so/]; end
puts Socket.getifaddrs.first.name
`;
const SPEED = `def fib(n) = n < 2 ? n : fib(n - 1) + fib(n - 2)
fib(24); start = Process.clock_gettime(Process::CLOCK_MONOTONIC); fib(27); puts Process.clock_gettime(Process::CLOCK_MONOTONIC) - start
`;

const answer = ({ method, url, headers, body }) => {
  const kept = new Headers(headers);
  for (const name of FORBIDDEN_TO_FETCH) kept.delete(name);
  return fetch(url, { method, headers: kept, body, duplex: 'half' });
};
const { backend, certificate } = await createHttpNetwork(answer, { log: (error) => console.log('tls:', error.message) });
const { vm, run, check } = await startVm({ out, net: backend, certificate, packages: ['ruby', 'ruby-bundler', 'make', 'nodejs', 'tzdata'], memoryMiB: 2048 });
await vm.mount('/mnt/guest', (await import('unkernel')).nodeFs('guest'), { readOnly: true });
await check('sh /mnt/guest/native-programs post-commit; for name in wasm-cc wasm-c++; do ln -s /opt/wasm/sdk/bin/$name /usr/local/bin/$name; done', { user: 'root' });
strictEqual((await check('readlink /usr/bin/ruby')).stdout, '/opt/wasm/ruby/ruby\n');
const FILES = { libraries: LIBRARIES, garbage: GARBAGE, concurrency: CONCURRENCY, processes: PROCESSES, network: NETWORK, foreign: FOREIGN, speed: SPEED };
await check('mkdir -p /tmp/ruby/site/spec; echo long > /tmp/ruby/long.rb');
for (const [name, text] of Object.entries(FILES)) await check(`cat > /tmp/ruby/${name}.rb`, { input: text });
await check('cat > /tmp/ruby/site/spec/array_spec.rb', { input: SPEC });
await check('cat > /tmp/ruby/site/app.rb', { input: SITE });
await check('cat > /tmp/ruby/point.c', { input: POINT });

const test = async (name, verify) => {
  const start = performance.now();
  await verify();
  console.log(`ok ${name} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
};
const prints = async (command, expected, code = 0) => {
  const { stdout, stderr, exitCode } = await run(`export GEM_HOME=/tmp/ruby/gems; cd /tmp/ruby && ${command}`);
  const printed = (stdout + stderr).slice(0, 5000);
  strictEqual(exitCode, code, `${command}\n${printed}`);
  if (expected instanceof RegExp) match(printed, expected);
  else strictEqual(printed, expected);
};

await test('the version is Alpine\'s', async () => {
  const asked = `-e 'p RUBY_VERSION, RUBY_PLATFORM, RUBY_PATCHLEVEL, $:, Gem::VERSION, RbConfig.ruby, Encoding.default_external, Gem.path'`;
  const [own, real] = [await check(`ruby ${asked}`), await check(`ruby.emulated ${asked}`)];
  strictEqual(own.stdout, real.stdout);
});
await test('libraries', () => prints('ruby libraries.rb', [
  'ca978112', '"---\\na:\\n- 1\\n-\\n"', '{"a" => [1.5, "é"]}', 'gz', '2027-01-30', '0cc175b9', '2', 'user', '1267650600228229401496703205376', 'ÉTÉ', '[233]', 'true', ''].join('\n')));
await test('garbage collection', () => prints('ruby garbage.rb', 'true\ntrue\n262143\n[["11", {1 => "v1"}], ["22", {2 => "v2"}], ["33", {3 => "v3"}]]\n'));
await test('fibers, threads, signals and jumps', () => prints('ruby concurrency.rb', [
  '[0, 2, 4, :end]', '1', '2', ':nested', '4', '4000', 'Timeout::Error', 'trapped', '"stack level too deep"', '0', '1', 'ensured', ''].join('\n')));
await test('processes', () => prints('ruby processes.rb 2> /dev/null', [
  '"shell\\n"', '0', 'false', '4', 'nil', '127', '["in", "error\\n"]', '"1\\n/usr\\n0077\\n"', '"both"', 'swapped', 'Errno::ENOENT', '15', '"/dev/pts/N\\nterminal\\r\\n"', 'false', 'replaced', ''].join('\n')));
await test('sockets and HTTPS', () => prints('ruby network.rb', 'hi\nhi\ntrue\nunix\n'));
await test('a file of 3 MB', () => prints(`ruby -e 'File.write("long.rb", "x = %q{" + "a b c d\\n" * 400_000 + "}; puts x.size")'; ruby long.rb`, '3200000\n'));
await test('errors', () => prints(`echo 'puts [1].fist' > bad.rb; ruby bad.rb`, /bad\.rb:1:in '<main>': undefined method 'fist' .*\n+puts \[1\]\.fist\n +\^+\nDid you mean\? +first/s, 1));
await test('an extension that only Alpine has', async () => {
  await check('cp /usr/lib/ruby/3.4.0/*/fiddle.so /tmp/ruby/other.so');
  await prints(`ruby -I. -e 'begin; require "other"; rescue LoadError => error; puts error.message; end'`, /Init_other/);
  await prints(`ruby -I. -e 'STDOUT.syswrite "begun\\n"; require "other"'`, /^begun\n.*other\.so is not for WebAssembly, run this program with ruby\.emulated/s, 1);
});
await test('functions of the C library and of one compiled here', async () => {
  await check('cd /tmp/ruby && wasm-cc -shared -fPIC -o point.so point.c');
  await prints('gem install ffi > ffi.log 2>&1 && ruby foreign.rb', ['5', '" dehllloorw"', '"3 a 1.50 1099511627776"', '[1.5, 2.5]', '1099511627779.5', '7', 'libnothing.so', 'lo', ''].join('\n'));
});
await test('Bundler, RSpec and Sinatra', async () => {
  await prints(`cd site && bundle init > /dev/null && bundle add sinatra rackup webrick rspec > log 2>&1 && bundle exec rspec`, /20 examples, 0 failures/);
  await vm.exec('sh', ['-c', 'cd /tmp/ruby/site; GEM_HOME=/tmp/ruby/gems bundle exec ruby app.rb > server.log 2>&1 &'], { user: 'user' });
  await prints('curl -s --retry 30 --retry-delay 1 --retry-connrefused http://127.0.0.1:4568/hello/ruby', 'hello ruby');
});
await test('a gem whose extension is compiled here', async () => {
  await prints('gem install bcrypt -v 3.1.20 > gem.log 2>&1 || cat gem.log', '');
  await prints(`ruby -e 'require "bcrypt"; word = Thread.new { GC.stress = true; BCrypt::Password.create("a", cost: 4) }.value; Fiber.new { p word == "a", word == "b" }.resume'`, 'true\nfalse\n');
});
await test('Rails', async () => {
  await prints('gem install rails > rails.log 2>&1 && PATH=/tmp/ruby/gems/bin:$PATH rails new shop --skip-git > new.log 2>&1 || cat new.log', '');
  await prints('cd shop && bin/rails generate scaffold product name price:decimal > ../scaffold.log 2>&1 && bin/rails db:migrate > ../migrate.log 2>&1 && bin/rails test', /7 runs, \d+ assertions, 0 failures, 0 errors/);
  await vm.exec('sh', ['-c', 'cd /tmp/ruby/shop; GEM_HOME=/tmp/ruby/gems bin/rails server > server.log 2>&1 & sleep 8'], { user: 'user' });
  await prints('curl -s http://127.0.0.1:3000/products', /<h1>Products<\/h1>/);
});
await test('speed', async () => {
  const [own, emulated] = [Number((await check('ruby /tmp/ruby/speed.rb')).stdout), Number((await check('ruby.emulated /tmp/ruby/speed.rb')).stdout)];
  ok(own < emulated / 3, `${own} s, ${emulated} emulated`);
});
process.exit(0);
