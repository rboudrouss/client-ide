const MOST_LINKS = 40;

const within = (root, path) => {
  if (path === root) return '';
  return path.startsWith(`${root}/`) ? path.slice(root.length) : undefined;
};

export function resolveInProject(fs, root, path, isFollowed) {
  const inside = within(root, path);
  if (inside === undefined) return undefined;
  let names = inside.split('/');
  let current = '';
  let links = 0;
  while (names.length) {
    const name = names.shift();
    if (!name || name === '.') continue;
    if (name === '..') {
      if (!current) return undefined;
      current = current.slice(0, current.lastIndexOf('/'));
      continue;
    }
    const next = `${current}/${name}`;
    const isLink = (isFollowed || names.some(Boolean)) && fs.stat(next)?.type === 'symlink';
    if (!isLink) {
      current = next;
      continue;
    }
    if (++links > MOST_LINKS) return undefined;
    const target = fs.readlink(next);
    const targetInside = target.startsWith('/') ? within(root, target) : undefined;
    if (target.startsWith('/') && targetInside === undefined) return undefined;
    if (targetInside !== undefined) current = '';
    names = [...(targetInside ?? target).split('/'), ...names];
  }
  return current || '/';
}
