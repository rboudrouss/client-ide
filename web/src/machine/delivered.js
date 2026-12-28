import { MemoryFs } from 'unkernel/web';
import { extensions, programs } from 'virtual:machine-files';

const PROGRAM = /^programs\/|\.sh$/;

export const DELIVERED = '/usr/lib/client-ide/site';
export const siteAddress = (path) => new URL(`/${path}`, window.location.origin).href;

export async function deliveredFiles() {
  const fs = new MemoryFs();
  const paths = [...programs.map((name) => `programs/${name}`), ...extensions.flatMap(({ name, files }) => files.map((file) => `extensions/${name}/${file}`))];
  await Promise.all(paths.map(async (path) => {
    const response = await fetch(siteAddress(path));
    if (!response.ok) throw new Error(`${response.url}: ${response.status}`);
    fs.mkdirp(`/${path.slice(0, path.lastIndexOf('/'))}`);
    fs.writeFile(`/${path}`, new Uint8Array(await response.arrayBuffer()), { mode: PROGRAM.test(path) ? 0o755 : 0o644 });
  }));
  return fs;
}
