const ADDRESS = /^\/port\/([0-9a-f]+)\/(\d+)(\/.*)?$/;

export const addressOf = (machine, port, path = '/') => `/port/${machine}/${port}${path}`;

export function parseAddress(pathname) {
  const [match, machine, port, path] = ADDRESS.exec(pathname) ?? [];
  return match && { machine, port: Number(port), path };
}
