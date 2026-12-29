const TOKENS = /\*\*\/|\*\*|\*|\?|\[[!^]?[^\]]+\]|\{[^{}]*\}|[.+^$()|[\]\\{}]/g;
const SIMPLE = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' };

const translated = (glob) => glob.replaceAll(TOKENS, (part) => {
  if (part in SIMPLE) return SIMPLE[part];
  if (part.length === 1) return `\\${part}`;
  if (part.startsWith('[')) return part.replace(/^\[!/, '[^');
  return `(?:${part.slice(1, -1).split(',').map(translated).join('|')})`;
});

export const patternOf = (glob) => new RegExp(`^${translated(glob.replace(/^\.\//, ''))}$`);
export const matchesGlob = (path, glob) => patternOf(glob).test(path);

export function globFiles({ readdirSync, existsSync }, { join, relative, resolve }, patterns, { cwd = '.', exclude, withFileTypes = false } = {}) {
  const root = resolve(String(cwd));
  const excluded = Array.isArray(exclude) ? exclude.map(patternOf) : [];
  const isExcluded = (path, entry) => excluded.some((pattern) => pattern.test(path)) || (typeof exclude === 'function' && exclude(withFileTypes ? entry : path));
  const found = new Map();
  for (const given of [patterns].flat()) {
    const glob = resolve(root, given);
    const parts = glob.split('/');
    const magic = parts.findIndex((part) => /[*?[{]/.test(part));
    if (magic < 0) {
      if (existsSync(glob)) found.set(relative(root, glob) || '.', undefined);
      continue;
    }
    const pattern = patternOf(glob);
    const depth = parts.includes('**') ? Infinity : parts.length;
    const visit = (directory) => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        const shown = relative(root, path);
        if (isExcluded(shown, entry)) continue;
        if (pattern.test(path) || pattern.test(`${path}/`)) found.set(shown, entry);
        if (entry.isDirectory() && path.split('/').length < depth) visit(path);
      }
    };
    const start = parts.slice(0, magic).join('/') || '/';
    if (existsSync(start)) visit(start);
  }
  return withFileTypes ? [...found.values()] : [...found.keys()];
}
