function start(script, origin, isModule) {
  const served = (address) => (typeof address === 'string' || address instanceof URL ? String(address).replace(/^file:\/\//, origin) : address);
  const { fetch, importScripts } = self;
  self.fetch = (address, options) => fetch(served(address), options);
  if (isModule) return import(served(script));
  self.importScripts = (...addresses) => importScripts(...addresses.map(served));
  return importScripts(served(script));
}

export const nestedWorker = (NativeWorker, OtherWorker) => function Worker(script, options) {
  if (!/^file:/.test(script)) return new OtherWorker(script, options);
  const source = `(${start})(${JSON.stringify(String(script))}, ${JSON.stringify(self.origin)}, ${options?.type === 'module'})`;
  const address = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  return new NativeWorker(address, options);
};
