import { deepStrictEqual, match, strictEqual } from 'node:assert';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const HOST = '/usr/lib/client-ide/proc-macro-host';

const MACROS = `
use proc_macro::{Delimiter, Group, Ident, Literal, Punct, Spacing, Span, TokenStream, TokenTree};

#[proc_macro_derive(Named, attributes(named))]
pub fn named(input: TokenStream) -> TokenStream {
    let mut tokens = input.into_iter();
    tokens.find(|token| matches!(token, TokenTree::Ident(ident) if ident.to_string() == "struct"));
    let name = tokens.next().unwrap();
    format!("impl {name} {{ pub fn name() -> &'static str {{ {:?} }} }}", name.to_string()).parse().unwrap()
}

#[proc_macro]
pub fn numbers(input: TokenStream) -> TokenStream {
    let count: u32 = input.to_string().parse().expect("a number");
    let mut inner = TokenStream::new();
    for number in 0..count {
        inner.extend([TokenTree::Literal(Literal::u32_suffixed(number)), TokenTree::Punct(Punct::new(',', Spacing::Alone))]);
    }
    TokenTree::Group(Group::new(Delimiter::Bracket, inner)).into()
}

#[proc_macro_attribute]
pub fn renamed(attribute: TokenStream, item: TokenStream) -> TokenStream {
    let mut previous = String::new();
    item.into_iter().map(|token| {
        let renames = previous == "fn";
        previous = token.to_string();
        if renames { Ident::new(&attribute.to_string(), Span::call_site()).into() } else { token }
    }).collect()
}
`;

const FILES = {
  'hello.rs': `use std::collections::BTreeMap;
fn main() {
    let mut words = BTreeMap::new();
    for word in "a b a c b a".split(' ') { *words.entry(word).or_insert(0) += 1; }
    println!("{words:?} {:.3} {}", 2f64.sqrt(), u128::MAX);
    std::process::exit(std::thread::spawn(|| 3).join().unwrap());
}`,
  'errors.rs': `#[derive(Debug)]
struct Point { x: i32 }
fn main() {
    let unused = 1;
    let point = Point { x: "text" };
    let moved = point;
    println!("{:?} {}", point, moved.y);
    missing();
}`,
  'borrows.rs': `fn main() { let mut list = vec![1]; let first = &list[0]; list.push(2); println!("{first}"); }`,
  'panics.rs': `fn main() { let list: Vec<i32> = vec![]; println!("{}", list[std::env::args().count()]); }`,
  'shared.rs': `pub trait Area { fn area(&self) -> f64; fn twice(&self) -> f64 { self.area() * 2.0 } }
pub struct Square<T>(pub T);
impl<T: Copy + Into<f64>> Area for Square<T> { fn area(&self) -> f64 { let side: f64 = self.0.into(); side * side } }
#[inline(never)] pub fn plain(a: i32) -> i32 { a.rotate_left(3) ^ 5 }
#[macro_export] macro_rules! square { ($side:expr) => { $crate::Square($side) } }`,
  'uses.rs': `use shared::{square, Area};
fn main() { println!("{} {} {}", square!(3i32).twice(), square!(1.5f32).area(), shared::plain(7)); }`,
  'macros.rs': `extern crate proc_macro;${MACROS}`,
  'derives.rs': `use macros::{numbers, renamed, Named};
#[derive(Named)] struct Boat { _length: u32 }
#[renamed(after)] fn before() -> usize { numbers!(4).len() }
fn main() { println!("{} {} {:?}", Boat::name(), after(), numbers!(3)); }`,
  'fails.rs': `fn main() { macros::numbers!(many); }`,
  'tests.rs': `#[test] fn passes() { assert_eq!(1 + 1, 2); }
#[test] fn fails() { assert_eq!(1 + 1, 3, "sum"); }`,
  'deep.rs': `fn main() { println!("{}", ${'('.repeat(100)}1${')'.repeat(100)}${' + 1'.repeat(1500)}); }`,
};
const PROJECT = {
  'Cargo.toml': `[workspace]\nmembers = ["app", "macros"]\nresolver = "3"\n`,
  'macros/Cargo.toml': `[package]\nname = "macros"\nversion = "0.1.0"\nedition = "2024"\n[lib]\nproc-macro = true\n`,
  'macros/src/lib.rs': MACROS,
  'app/Cargo.toml': `[package]\nname = "app"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\nmacros = { path = "../macros" }\n`,
  'app/build.rs': `fn main() { println!("cargo::rustc-env=BUILT=by a script"); println!("cargo::rerun-if-changed=build.rs"); }`,
  'app/src/main.rs': `#[derive(macros::Named)] struct Boat;
fn main() { println!("{} {}", Boat::name(), env!("BUILT")); }
#[cfg(test)] mod tests { #[test] fn named() { assert_eq!(super::Boat::name(), "Boat"); } }`,
};

const { vm, run, check } = await startVm({ out, packages: ['cargo'], memoryMiB: 3072 });
const write = async (directory, files) => {
  for (const [path, text] of Object.entries(files)) await check(`mkdir -p "$(dirname ${directory}/${path})" && cat > ${directory}/${path}`, { input: text });
};
await check(`mkdir -p ${HOST.slice(0, HOST.lastIndexOf('/'))} && cp /opt/wasm/guest/proc-macro-host ${HOST}`, { user: 'root' });
strictEqual((await check('readlink /usr/bin/rustc || true')).stdout, '');
await vm.mount('/mnt/guest', (await import('unkernel')).nodeFs('guest'), { readOnly: true });
await check('sh /mnt/guest/native-programs post-commit', { user: 'root' });
strictEqual((await check('readlink /usr/bin/rustc')).stdout, '/opt/wasm/rust/rustc\n');

const same = async (name, command) => {
  const results = [];
  for (const [kind, rustc, other] of [['own', 'rustc', 'rustc.emulated'], ['real', 'rustc.emulated', 'rustc']]) {
    await check(`mkdir -p /tmp/${kind}`);
    await write(`/tmp/${kind}`, FILES);
    const { stdout, stderr, exitCode, ms } = await run(`cd /tmp/${kind}; ${command}`, { env: { RUSTC: rustc, OTHER: other } });
    const [shown, errors] = [stdout, stderr].map((text) => text.replace(/\(\d+\) panicked/g, '(1) panicked'));
    results.push({ stdout: shown, stderr: errors, exitCode, ms: Math.round(ms) });
  }
  const [{ ms: own, ...mine }, { ms: real, ...theirs }] = results;
  deepStrictEqual(mine, theirs, name);
  console.log(`ok   ${name}: ${own} ms, ${real} emulated`);
};

await same('version', '$RUSTC -vV; $RUSTC --print sysroot --print cfg --print target-libdir; $RUSTC --help');
await same('a program', '$RUSTC hello.rs && ./hello; echo $?');
await same('an optimized program', '$RUSTC -O --edition 2024 hello.rs && ./hello; echo $?');
await same('errors', '$RUSTC errors.rs; echo $?; $RUSTC --error-format=json borrows.rs; $RUSTC --explain E0382 | head -5; $RUSTC missing.rs');
await same('a panic', '$RUSTC -g panics.rs && RUST_BACKTRACE=1 ./panics 2>&1 | grep -v " at /"');
await same('a program from the standard input', `echo 'fn main() { println!("{}", 1) }' | $RUSTC -o one - && ./one`);
await same('a library read by the other', '$RUSTC --crate-type rlib shared.rs && $OTHER --extern shared=libshared.rlib uses.rs && ./uses');
await same('a dynamic library read by the other', '$RUSTC --crate-type dylib -C prefer-dynamic shared.rs && $OTHER -C prefer-dynamic --extern shared=libshared.so uses.rs && LD_LIBRARY_PATH=.:/usr/lib ./uses');
await same('macros', '$RUSTC --edition 2024 --crate-type proc-macro macros.rs && $RUSTC --edition 2024 --extern macros=libmacros.so derives.rs && ./derives; $RUSTC --extern macros=libmacros.so fails.rs; echo $?');
await same('macros of the other', '$OTHER --edition 2024 --crate-type proc-macro macros.rs && $RUSTC --edition 2024 --extern macros=libmacros.so derives.rs && ./derives');
await same('tests', '$RUSTC --test tests.rs && ./tests --test-threads=1 | sed "s/finished in.*//"');
await same('deep expressions', '$RUSTC deep.rs && ./deep');
await same('an incremental build', '$RUSTC -C incremental=cache hello.rs && sed -i s/exit/abs/ hello.rs && $RUSTC -C incremental=cache hello.rs; sed -i "s/process::abs/process::exit/" hello.rs; $RUSTC -C incremental=cache hello.rs && ./hello; echo $?');
await same('assembly and bitcode', '$RUSTC -O --crate-type lib --emit=asm,llvm-ir shared.rs && grep -v "^; ModuleID\\|^source_filename" shared.ll && cat shared.s');

await write('/tmp/project', PROJECT);
const built = await check('cd /tmp/project && cargo --offline run && touch app/src/main.rs && cargo --offline build');
strictEqual(built.stdout, 'Boat by a script\n');
strictEqual((built.stderr.match(/Compiling macros/g) ?? []).length, 1);
match((await check('cd /tmp/project && cargo --offline test')).stdout, /test tests::named \.\.\. ok/);
console.log(`ok   a project: ${Math.round(built.ms)} ms`);
await vm.stop();
process.exit();
