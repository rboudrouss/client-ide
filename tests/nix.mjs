import { openIde } from './browser.mjs';

const { page, test, inGuest, untilFile, guestReady, finish, palette } = await openIde({ screenshots: process.argv[2] });

const FLAKE = `{
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  outputs = { nixpkgs, ... }: let pkgs = nixpkgs.legacyPackages.aarch64-linux; in {
    packages.aarch64-linux.default = pkgs.writeShellScriptBin "greet" "echo Hello from Nix";
    devShells.aarch64-linux.default = pkgs.mkShellNoCC { packages = [ pkgs.jq ]; FROM_FLAKE = "yes"; shellHook = "greeting=hooked"; };
  };
}
`;
const status = (text) => page.locator('.statusbar-item').filter({ hasText: text });
const terminalSays = async (command, expected) => {
  await page.locator('.terminal .xterm-screen').last().click();
  await page.keyboard.type(`${command} > /tmp/said; mv /tmp/said /tmp/${expected}\n`);
  await untilFile(`/tmp/${expected}`, expected);
};

await test('the guest starts', guestReady);
await test('a flake in the project proposes its shell', async () => {
  await inGuest('cat > flake.nix', FLAKE);
  await status('Nix Shell').waitFor({ timeout: 10_000 });
});
await test('nixpkgs is locked natively', async () => {
  const { exitCode, stderr } = await inGuest('nix flake lock');
  if (exitCode || !/Downloading NixOS\/nixpkgs/.test(stderr)) throw new Error(stderr);
});
await test('the shell is loaded', async () => {
  await palette('Nix: Load Development Shell');
  await status('Nix Shell').locator('.codicon-check').waitFor({ timeout: 100_000 });
});
await test('terminals use it', async () => {
  await terminalSays('echo $FROM_FLAKE$greeting', 'yeshooked');
  await terminalSays('jq -rn \'"jq"\'', 'jq');
  const { stdout } = await inGuest('readlink -f "$(command -v jq)"');
  if (/nix/.test(stdout)) throw new Error('The shell leaks out of the terminals.');
});
await test('packages come decompressed from the page', async () => {
  const { exitCode, stdout, stderr } = await inGuest('nix run nixpkgs#hello');
  if (exitCode || stdout !== 'Hello, world!\n' || !/hello.* from 'file:\/\/\/run\/cache\.nixos\.org'/.test(stderr)) throw new Error(stdout + stderr);
});
await test('also those of other caches', async () => {
  const { exitCode, stdout, stderr } = await inGuest('path=$(nix eval --raw nixpkgs#which) && nix copy --from https://cache.nixos.org --to /tmp/copy "$path" && ls /tmp/copy$path/bin');
  if (exitCode || stdout !== 'which\n') throw new Error(stdout + stderr);
});
await test('the flake view shows its inputs and outputs', async () => {
  await page.getByRole('button', { name: 'Flake Section' }).click();
  await page.getByRole('treeitem', { name: /^nixpkgs/ }).waitFor({ timeout: 10_000 });
  await page.getByRole('treeitem', { name: 'Outputs' }).click();
  await page.getByRole('treeitem', { name: /greet/ }).waitFor({ timeout: 60_000 });
});
await test('a change of the flake proposes to reload it', async () => {
  await inGuest('echo "# changed" >> flake.nix');
  await status('Reload Nix Shell').waitFor({ timeout: 10_000 });
});
await test('nil reports an error', async () => {
  await inGuest('echo "{ a = missing; }" > broken.nix');
  await page.getByRole('treeitem', { name: 'broken.nix' }).dblclick();
  await page.locator('.squiggly-error').first().waitFor({ timeout: 20_000 });
});
await test('the shell is still there after a reload', async () => {
  await page.reload();
  await guestReady();
  await status('Reload Nix Shell').waitFor({ timeout: 10_000 });
  await inGuest('rm -f /tmp/yeshooked');
  await terminalSays('echo $FROM_FLAKE$greeting', 'yeshooked');
  const { exitCode, stderr } = await inGuest('nix flake metadata');
  if (exitCode || /Downloading/.test(stderr)) throw new Error(stderr);
});
await finish();
