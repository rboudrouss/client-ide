const KEY = 'client-ide.links';
const read = () => JSON.parse(localStorage.getItem(KEY) ?? '[]');
const write = (links) => localStorage.setItem(KEY, JSON.stringify(links));

export const createdLinks = () => read().filter(({ expires }) => expires > Date.now());
export const rememberLink = (link) => write([link, ...createdLinks()]);
export const forgetLink = ({ id }) => write(createdLinks().filter((link) => link.id !== id));
