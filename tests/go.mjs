import { join } from 'node:path';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { vm, run } = await startVm({ out, mounts: { '/mnt/tests': join(import.meta.dirname, 'go') }, packages: ['go'] });

let failures = 0;
const test = async (name, command, expected = '') => {
  const { exitCode, stdout, stderr, ms } = await run(command);
  const passed = exitCode === 0 && stdout === expected;
  if (!passed) failures++;
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name} (${(ms / 1000).toFixed(2)} s)`);
  if (!passed) console.log(`exit ${exitCode}\n${stdout}${stderr}`);
};

await test('the WASI go comes first', 'command -v go && go env GOOS GOARCH GOROOT', '/opt/wasm/bin/go\nlinux\nwasm\n/opt/wasm/go\n');
await test('the standard library builds', 'go build std');
await test('files, processes, signals and network of Linux', `
  cp -r /mnt/tests/linux . && cd linux && go build && mkfifo done
  { until grep -q ready output 2> /dev/null; do sleep 0.1; done; sleep 1; } | ./linux > output; code=$?
  grep -v ready output; exit $code`);
await test('go run', 'cp -r /mnt/tests/project . && cd project && go run .', 'Hello from Go 42\n');
await test('go test', 'cd project && go test > output && grep -q "^ok" output && sed -i "s/!= 4/!= 5/" main_test.go && ! go test > output && grep -q "main_test.go:7: 2 \\* 2 is not 4" output');
await test('go vet', `cd project && go vet . && sed -i 's/Println(/Printf("%s", /' main.go && ! go vet 2> output && grep -q 'call needs 1 arg but has 2 args' output`);
await test('gofmt', `printf 'package a\\nfunc  f( ) { }\\n' | gofmt`, 'package a\n\nfunc f() {}\n');
await test('a program for arm64', `mkdir arm64 && cd arm64 && go mod init arm64 2> /dev/null && echo 'package main; func main() { print("arm64") }' > main.go && GOARCH=arm64 go build && head -c 4 arm64 | tail -c 3 && ./arm64 2>&1`, 'ELFarm64');
await test('the same object files as the emulated compiler', `
  sources=$(ls /usr/lib/go/src/internal/goarch/goarch.go /usr/lib/go/src/internal/goarch/*goarch_arm64.go)
  export GOARCH=arm64 GOROOT=/usr/lib/go
  /usr/lib/go/pkg/tool/linux_arm64/compile -p internal/goarch -std -o emulated.a $sources
  /opt/wasm/go/pkg/tool/linux_wasm/compile -p internal/goarch -std -o wasm.a $sources
  cmp emulated.a wasm.a`);

await vm.stop();
process.exit(failures ? 1 : 0);
