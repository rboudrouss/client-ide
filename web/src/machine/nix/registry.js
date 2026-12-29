export const REGISTRY = 'https://channels.nixos.org/flake-registry.json';

const isChannel = ({ from, to }) => from.id === 'nixpkgs' && to.type === 'tarball';

export async function flakeRegistry() {
  const response = await fetch(REGISTRY);
  if (!response.ok) throw new Error(`${REGISTRY}: ${response.status}`);
  const { flakes, ...registry } = await response.json();
  return { ...registry, flakes: flakes.filter((entry) => !isChannel(entry)) };
}
