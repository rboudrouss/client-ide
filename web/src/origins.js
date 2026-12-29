const originFor = (purpose) => (ide) => {
  const { protocol, host, hostname } = new URL(ide);
  return `${protocol}//${/(^|\.)localhost$/.test(hostname) ? `${purpose}.${host}` : host.replace(/^[^.]+/, `$&-${purpose}`)}`;
};

export const portsOrigin = originFor('ports');
export const webviewsOrigin = originFor('webviews');
