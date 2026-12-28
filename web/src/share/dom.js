export function element(tag, properties = {}, ...children) {
  const { dataset = {}, ...rest } = properties;
  const created = Object.assign(document.createElement(tag), rest);
  Object.assign(created.dataset, dataset);
  created.append(...children.flat().filter((child) => child !== undefined && child !== false));
  return created;
}
