import { PROJECT } from '../projects/current.js';

const DESCRIBES_SHELL = /^(?:flake\.lock|.*\.nix)$/;

export const changesShell = (path) => DESCRIBES_SHELL.test(path.slice(path.lastIndexOf('/') + 1));

export async function fingerprint(files) {
  const names = (await files.readdir(PROJECT)).map(({ name }) => name).filter(changesShell).sort();
  const contents = await Promise.all(names.map((name) => files.read(`${PROJECT}/${name}`)));
  const digest = await crypto.subtle.digest('SHA-256', await new Blob(contents.flatMap((content, index) => [names[index], '\0', content, '\0'])).arrayBuffer());
  return new Uint8Array(digest).toHex();
}
