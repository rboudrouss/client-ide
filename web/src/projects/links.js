const PARAMETER = 'files';
export const SHARED = 'shared-';
const GITHUB = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/tree\/([^?#]+)|@([^?#]+))?\/?$/;
const COMPRESSION = 'deflate-raw';

const transform = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function linkTo(files) {
  const listed = files.map(({ path, mode, content }) => [path, mode, content.toBase64()]);
  const compressed = await transform(JSON.stringify(listed), new CompressionStream(COMPRESSION));
  return `${window.location.origin}/#${PARAMETER}=${compressed.toBase64({ alphabet: 'base64url', omitPadding: true })}`;
}

export async function readLink(hash) {
  const shared = new URLSearchParams(hash.slice(1)).get(PARAMETER);
  if (!shared) return undefined;
  const compressed = Uint8Array.fromBase64(shared, { alphabet: 'base64url' });
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', compressed));
  const listed = JSON.parse(new TextDecoder().decode(await transform(compressed, new DecompressionStream(COMPRESSION))));
  return { name: `${SHARED}${digest.slice(0, 4).toHex()}`, files: listed.map(([path, mode, content]) => ({ path, mode, content: Uint8Array.fromBase64(content) })) };
}

export function parseRepository(text) {
  const [, github, tree, ref = tree] = GITHUB.exec(text) ?? [];
  const url = github ? `https://github.com/${github}.git` : text;
  if (!/^https:\/\/[^\s]+$/.test(url)) return undefined;
  const name = new URL(url).pathname.split('/').filter(Boolean).at(-1)?.replace(/\.git$/, '').replace(/[^\w.@+-]/g, '-').replace(/^\.+/, '');
  return name && { url, ref, name };
}
