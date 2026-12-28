import { NIX_ENVIRONMENT } from './sources.js';

const VERSION = 7;
const INPUTS = 'inputs: builtins.mapAttrs (_: input: if input ? url then builtins.parseFlakeRef input.url else removeAttrs input [ "flake" "follows" "inputs" ]) inputs';
const REGISTRY = 'https://channels.nixos.org/flake-registry.json';

const without = ({ dir, ...reference }) => reference;

async function resolve(reference) {
  if (reference.type !== 'indirect') return reference;
  const { flakes } = await (await fetch(REGISTRY)).json();
  const { to } = flakes.find(({ from }) => from.id === reference.id) ?? {};
  return to && { ...to, ...(reference.ref && { ref: reference.ref }), ...(reference.rev && { rev: reference.rev }) };
}

async function revisionOf({ owner, repo, ref = 'HEAD', rev }) {
  if (rev) return rev;
  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`, { headers: { accept: 'application/vnd.github.sha' } });
  if (!response.ok) throw new Error(`${owner}/${repo}: ${response.status}`);
  return response.text();
}

const read = async (vm, path) => {
  const { exitCode, stdout } = await vm.exec('cat', [path], { user: 'user' });
  return exitCode ? undefined : stdout;
};

export async function flakeInputs(vm, directory) {
  const { exitCode, stdout } = await vm.exec('/usr/bin/nix', ['eval', '--json', '--file', `${directory}/flake.nix`, '--apply', INPUTS, 'inputs'], { user: 'user', env: NIX_ENVIRONMENT });
  return exitCode ? {} : JSON.parse(stdout);
}

export async function inputsAt(vm, directory, { owner, repo, rev }) {
  const names = [];
  for (const [name, original] of Object.entries(await flakeInputs(vm, directory))) {
    const resolved = await resolve(original);
    if (resolved?.type !== 'github' || resolved.owner.toLowerCase() !== owner.toLowerCase() || resolved.repo.toLowerCase() !== repo.toLowerCase()) continue;
    if (await revisionOf(resolved) === rev) names.push([name, original]);
  }
  return names;
}

export async function lockInputs(vm, directory, inputs, { owner, repo, rev, narHash, lastModified }) {
  const path = `${directory}/flake.lock`;
  const lock = JSON.parse(await read(vm, path) ?? JSON.stringify({ nodes: { root: {} }, root: 'root', version: VERSION }));
  const root = lock.nodes[lock.root];
  let changed = false;
  for (const [name, original] of inputs) {
    const current = root.inputs?.[name];
    const node = typeof current === 'string' ? current : name in lock.nodes ? `${name}-${rev.slice(0, 7)}` : name;
    if (lock.nodes[node]?.locked.rev === rev) continue;
    lock.nodes[node] = { locked: { lastModified, narHash, owner, repo, rev, type: 'github' }, original: without(original) };
    root.inputs = { ...root.inputs, [name]: node };
    changed = true;
  }
  if (changed) await vm.exec('sh', ['-c', 'cat > "$1"', 'lock', path], { user: 'user', input: `${JSON.stringify(lock, null, 2)}\n` });
  return changed;
}

export async function otherInputs(vm, directory, done, updating) {
  const [, ...asked] = updating.split(' ').filter(Boolean);
  const names = asked.length ? asked : Object.keys(await flakeInputs(vm, directory));
  return names.filter((name) => !done.some(([other]) => other === name));
}

export const isNewest = async ({ rev }) => await revisionOf(await resolve({ type: 'indirect', id: 'nixpkgs' })) === rev;
