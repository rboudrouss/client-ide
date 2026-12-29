export function rowReader(names, { hasPrototype = true } = {}) {
  const parts = names.map((name, i) => `[${JSON.stringify(name)}]: read(${i})`);
  return new Function(`return (read) => ({ ${[...(hasPrototype ? [] : ['__proto__: null']), ...parts].join(', ')} });`)();
}
