import { openIde } from './browser.mjs';

const { page, test, palette, inGuest, untilFile, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const CRATE = '/home/user/rust/hello-rust';
const INSTALLED = 240_000;
const code = page.locator('.editor-instance .view-lines');
const problem = (name) => page.getByRole('treeitem', { name }).first();

const DERIVED = `use macros::Named;

#[derive(Named)]
struct Boat;

fn main() {
    println!("{}", Boat::name());
}
`;
const MACRO = `use proc_macro::TokenStream;

#[proc_macro_derive(Named)]
pub fn named(input: TokenStream) -> TokenStream {
    let name = input.into_iter().nth(1).unwrap();
    format!("impl {name} {{ fn name() -> &'static str {{ \\"{name}\\" }} }}").parse().unwrap()
}
`;

const TESTED = `fn main() {
    println!("{}", double(2));
}

fn double(value: u32) -> u32 {
    2 * value
}

#[cfg(test)]
mod tests {
    #[test]
    fn twice() {
        assert_eq!(super::double(2), 4);
    }

    #[test]
    fn wrong() {
        assert_eq!(super::double(2), 5);
    }
}
`;

await test('the guest starts', guestReady);
await test('Rust is installed with an example', async () => {
  await page.goto(new URL('/?language=Rust', page.url()).href);
  await page.waitForURL('**/?project=*');
  await page.getByRole('tab', { name: 'main.rs' }).waitFor({ timeout: INSTALLED });
  await guestReady();
});
await test('it is compiled by the native rustc', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type(' > /tmp/output; readlink /usr/bin/rustc >> /tmp/output\n');
  await untilFile('/tmp/output', 'Hello from Rust\n/opt/wasm/rust/rustc', INSTALLED);
});
await test('the native rust-analyzer shows an error', async () => {
  await code.getByText('Hello from Rust').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('fn main() {\n    let size: u32 = "text";\n    println!("{size}");\n}\n');
  await page.keyboard.press('Control+Shift+M');
  await problem(/expected u32, found &('static )?str|mismatched types/).waitFor({ timeout: INSTALLED });
  const { stdout } = await inGuest('ps -o args | grep rust-analyzer');
  if (!stdout.includes('/opt/wasm/rust/rust-analyzer')) throw new Error(stdout);
});
await test('it expands the macros of the project', async () => {
  await inGuest(`mkdir -p ${CRATE}/macros/src && cat > ${CRATE}/macros/Cargo.toml`, '[package]\nname = "macros"\nversion = "0.1.0"\nedition = "2024"\n\n[lib]\nproc-macro = true\n');
  await inGuest(`cat > ${CRATE}/macros/src/lib.rs`, MACRO);
  await inGuest(`cat >> ${CRATE}/Cargo.toml`, '\n[dependencies]\nmacros = { path = "macros" }\n');
  await page.locator('.editor-instance .view-line').first().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(DERIVED);
  await page.keyboard.press('Control+s');
  const name = code.getByText('name', { exact: true }).last();
  for (const start = Date.now(); Date.now() - start < INSTALLED;) {
    await page.keyboard.press('Escape');
    await name.hover();
    if (await page.locator('.monaco-hover').getByText(/fn name\(\)/).first().waitFor({ timeout: 5000 }).then(() => true, () => false)) return;
  }
  throw new Error('no documentation of the generated function');
});
await test('it formats, and clippy finds what is careless', async () => {
  await page.locator('.editor-instance .view-line').first().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('fn main(){let list=vec![1];if list.len()==0{println!("none")}}');
  await page.keyboard.press('Control+Shift+I');
  await code.getByText('if list.len() == 0 {').waitFor({ timeout: INSTALLED });
  await page.keyboard.press('Control+s');
  await untilFile(`${CRATE}/src/main.rs`, 'fn main() {\n    let list = vec![1];\n    if list.len() == 0 {\n        println!("none")\n    }\n}');
  const { stderr } = await inGuest(`cd ${CRATE} && cargo clippy`);
  if (!stderr.includes('len_zero')) throw new Error(stderr);
});
await test('the native cargo downloads packages', async () => {
  const { stderr } = await inGuest(`cd ${CRATE} && cargo add itoa ryu && cargo fetch && ls ~/.cargo/registry/src/*/itoa-*/src/lib.rs`);
  if (!/Downloaded itoa v/.test(stderr)) throw new Error(stderr);
});
await test('its tests are in the Testing view', async () => {
  const inTree = (name) => page.locator('.test-explorer').getByRole('treeitem', { name }).first();
  await inGuest(`cat > ${CRATE}/src/main.rs`, TESTED);
  await page.locator('.activitybar').getByRole('tab', { name: /^Testing/ }).click();
  await inTree(/hello_rust/).waitFor({ timeout: 60_000 });
  await palette('Test: Run All Tests');
  await inTree(/hello_rust.*Failed/).waitFor({ timeout: INSTALLED });
  await page.locator('.editor-instance').getByText('Test Failed').waitFor();
  for (const name of ['wrong', 'twice']) await page.locator('.testing-output-tree, .test-output-peek-tree').getByText(name).first().waitFor();
});
await test('it has nothing to say about its settings', async () => {
  await page.locator('.statusbar').getByText('rust-analyzer').hover();
  const status = page.locator('.workbench-hover, .monaco-hover').filter({ hasText: 'Server Version' });
  await status.waitFor({ timeout: 10_000 });
  if (/invalid|error|failed/i.test(await status.innerText())) throw new Error(await status.innerText());
});
await finish();
