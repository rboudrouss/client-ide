import { createZip } from '../zip.js';
import { NAME } from './current.js';

export async function download(files) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await createZip(files)), download: `${NAME}.zip` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
