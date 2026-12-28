const ADDRESS = /^\/port\/([0-9a-f]+)\/(\d+)(\/.*)?$/;

export const addressOf = (machine, port, path = '/') => `/port/${machine}/${port}${path}`;

export function parseAddress(pathname) {
  const [match, machine, port, path] = ADDRESS.exec(pathname) ?? [];
  return match && { machine, port: Number(port), path };
}

export function portsOrigin(ide) {
  const { protocol, host, hostname } = new URL(ide);
  return `${protocol}//${/(^|\.)localhost$/.test(hostname) ? `ports.${host}` : host.replace(/^[^.]+/, '$&-ports')}`;
}
