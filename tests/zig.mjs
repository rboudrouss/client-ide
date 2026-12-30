import { match, strictEqual } from 'node:assert';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const FILES = {
  'hello.zig': `const std = @import("std");
pub fn main(init: std.process.Init) !void {
    var buffer: [256]u8 = undefined;
    var writer = std.Io.File.stdout().writer(init.io, &buffer);
    var words: std.StringArrayHashMapUnmanaged(u32) = .empty;
    defer words.deinit(init.gpa);
    var parts = std.mem.splitScalar(u8, "a b a c b a", ' ');
    while (parts.next()) |word| {
        const entry = try words.getOrPutValue(init.gpa, word, 0);
        entry.value_ptr.* += 1;
    }
    for (words.keys(), words.values()) |word, count| try writer.interface.print("{s}{d} ", .{ word, count });
    if (!@import("builtin").single_threaded) {
        const thread = try std.Thread.spawn(.{}, square, .{&words.values()[0]});
        thread.join();
    }
    try writer.interface.print("{d} {d:.3} {d}\\n", .{ words.values()[0], @sqrt(2.0), std.math.maxInt(u128) });
    try writer.interface.flush();
}
fn square(value: *u32) void { value.* *= value.*; }`,
  'wide.zig': `const std = @import("std");
const Wide = struct { value: i96, fn get(self: Wide) i96 { return self.value; } };
fn narrow(wide: Wide) u64 { return @intCast(wide.get()); }
test "integers of 96 bits" {
    var wide: Wide = .{ .value = 80_000_000 };
    _ = &wide;
    try std.testing.expectEqual(80_000_000, narrow(wide));
    try std.testing.expect(wide.get() < 0xffff_ffff_ffff_ffff);
    try std.testing.expectEqual(0x1_0000_0000_0000_0000 - 1, @as(i96, narrow(.{ .value = 0xffff_ffff_ffff_ffff })));
}
test "half precision and vectors" {
    var half: f16 = 1.5;
    _ = &half;
    const vector: @Vector(4, f16) = @splat(half);
    try std.testing.expectEqual(6.0, @reduce(.Add, vector));
}
test "fails" { try std.testing.expectEqual(2, 1 + 2); }`,
  'panics.zig': `pub fn main() void { var list = [_]u8{ 1, 2, 3 }; var index: usize = 3; _ = &index; list[index] = 1; }`,
  'errors.zig': `const std = @import("std");
pub fn main() !void {
    const size: u32 = "text";
    const unused = 1;
    std.debug.print("{d}\\n", .{ size, missing });
}`,
  'types.zig': `const std = @import("std");
const Shape = union(enum) { square: f32, circle: f32 };
pub fn main() void {
    const shape: Shape = .{ .square = 2 };
    switch (shape) { .square => |side| std.debug.print("{d}\\n", .{side + "1"}) }
}`,
  'ugly.zig': `const std=@import( "std" );
pub fn   main( )void{ const a=[_]u8{1,2,
 3};if(a.len>2){std.debug.print( "{d}\\n",.{a[0]} );}else{} }`,
  'add.zig': `export fn add(a: i32, b: i32) i32 { return a + b; }`,
  'calls.zig': `extern fn triple(c_int) c_int;\npub fn main() void { @import("std").debug.print("{d}\\n", .{triple(2)}); }`,
  'triple.c': `int triple(int value) { return 3 * value; }`,
  'mixed.c': `#include <stdio.h>\n#include <arm_neon.h>\nint add(int, int);
int main(void) { printf("%d %d\\n", add(1, 2), vgetq_lane_s32(vaddq_s32(vdupq_n_s32(2), vdupq_n_s32(3)), 1)); return 0; }`,
  'classes.cpp': `#include <iostream>\n#include <vector>\nint main() { std::vector<int> list{1, 2, 3}; int sum = 0; for (int item : list) sum += item; std::cout << sum << std::endl; }`,
};

const { vm, run, check } = await startVm({ out, packages: ['zig', 'musl-dev', 'linux-headers', 'file'], memoryMiB: 3072 });
await vm.mount('/mnt/guest', (await import('unkernel')).nodeFs('guest'), { readOnly: true });
await check('sh /mnt/guest/native-programs post-commit', { user: 'root' });
strictEqual((await check('readlink /usr/bin/zig')).stdout, '/opt/wasm/zig/zig\n');
await check('mkdir -p /tmp/zig');
for (const [name, text] of Object.entries(FILES)) await check(`cat > /tmp/zig/${name}`, { input: text });

const test = async (name, verify) => {
  const start = performance.now();
  await verify();
  console.log(`ok ${name} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
};
const zig = (command) => run(`cd /tmp/zig && ${command}`);
const prints = async (command, expected, code = 0) => {
  const { stdout, stderr, exitCode } = await zig(command);
  const printed = (stdout + stderr).slice(0, 5000);
  strictEqual(exitCode, code, `${command}\n${printed}`);
  if (expected instanceof RegExp) match(printed, expected);
  else strictEqual(printed, expected);
};
const same = (command) => test(`${command}, as Alpine's`, async () => {
  const [own, real] = [await zig(command), await zig(command.replaceAll(/\bzig (?=[a-z])(?<!\.zig )/g, 'zig.emulated '))];
  strictEqual(own.stdout + own.stderr, real.stdout + real.stderr);
  strictEqual(own.exitCode, real.exitCode);
  match(own.stdout + own.stderr, /./);
});

await same('zig version');
await same('zig env | grep -v zig_exe');
await same('zig build-exe hello.zig --show-builtin');
await same('zig ast-check errors.zig');
await same('zig fmt --stdin < ugly.zig');
await same('zig build-exe types.zig');
await test('a program', () => prints('zig run hello.zig', 'a3 b2 c1 9 1.414 340282366920938463463374607431768211455\n'));
await test('the same again', () => prints('zig run hello.zig', /^a3/));
await test('it is optimized', () => prints('zig build-exe -OReleaseFast hello.zig && ./hello', /^a3/));
await test('tests', () => prints('zig test wide.zig', /expected 2, found 3[^]*2 passed; 0 skipped; 1 failed/, 1));
await test('a panic shows where', () => prints('zig run panics.zig', /index out of bounds: index 3, len 3\n\/tmp\/zig\/panics.zig:1:\d+: 0x\w+ in main/, null));
await test('Zig and C together', () => prints('zig build-exe calls.zig triple.c && ./calls', '6\n'));
await test('a compiler for C', () => prints('zig build-obj add.zig && zig cc -O2 -Wall mixed.c add.o -o mixed && ./mixed && zig ar rcs libadd.a add.o && zig cc mixed.c -L. -ladd -o mixed && ./mixed', '3 5\n3 5\n'));
await test('a compiler for C++, with its library', () => prints('zig c++ classes.cpp -o classes && ./classes', '6\n'));
await test('the C library of another target', () => prints('zig cc -target aarch64-linux-musl -static mixed.c add.o -o static && ./static && file static', /^3 5\n.*statically linked/));
for (const [target, kind] of [['x86_64-windows', /PE32\+.*x86-64/], ['x86_64-linux', /ELF 64-bit.*x86-64/], ['aarch64-macos', /Mach-O 64-bit arm64/], ['riscv64-linux', /ELF 64-bit.*RISC-V/], ['arm-linux', /ELF 32-bit.*ARM/], ['wasm32-wasi', /WebAssembly/]]) {
  await test(`a program for ${target}`, async () => {
    await prints(`zig build-exe -OReleaseSmall -target ${target} hello.zig -femit-bin=other`, '');
    await prints('file other', kind);
  });
}
await test('a project', async () => {
  await prints('mkdir -p project && cd project && zig init', /created build.zig/);
  await prints('cd project && zig build run', /All your codebase are belong to us.\n/);
  await prints('cd project && zig build test --summary all', /3\/3 tests passed/);
});
process.exit(0);
