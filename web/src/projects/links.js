const GITHUB = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/tree\/([^?#]+)|@([^?#]+))?\/?$/;

export function parseRepository(text) {
  const [, github, tree, ref = tree] = GITHUB.exec(text) ?? [];
  const url = github ? `https://github.com/${github}.git` : text;
  if (!/^https:\/\/[^\s]+$/.test(url)) return undefined;
  const name = new URL(url).pathname.split('/').filter(Boolean).at(-1)?.replace(/\.git$/, '').replace(/[^\w.@+-]/g, '-').replace(/^\.+/, '');
  return name && { url, ref, name };
}
