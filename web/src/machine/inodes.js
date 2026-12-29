const ROOT = 1;
const ROOT_IN_MACHINE = (() => {
  const [first, second, prime] = [0x811c9dc5, 0x050c5d1f, 0x01000193];
  const slash = '/'.charCodeAt(0);
  const high = (Math.imul(first ^ slash, prime) >>> 1) | 0x40000000;
  const low = (Math.imul(second ^ slash, prime) ^ (second >>> 15)) >>> 0;
  return (1n << 63n) + (BigInt(high) << 32n) + BigInt(low) + 2n;
})();

export const inodeInMachine = (path, inode) => (path === '/' ? ROOT_IN_MACHINE : BigInt(inode) + 2n);

export const inodeInMemory = (inode) => (inode === ROOT_IN_MACHINE ? ROOT : Number(inode - 2n));
