export const EXTENSIONS = '/home/user/.vscode/extensions';
export const APPLICATION = '/usr/lib/client-ide/site';
export const BUILT_IN_EXTENSIONS = `${APPLICATION}/extensions`;
export const EXTENSIONS_CACHE = 'client-ide-extensions';
export const archivePath = (directory) => `${EXTENSIONS}/${directory}.vsix`;
export const NODE_PORT = 'client-ide.node';
export const EXTENSIONS_DATA = '/home/user/.vscode/data';

const isInMachine = ({ main, extensionLocation: { path } }) => main && [EXTENSIONS, BUILT_IN_EXTENSIONS].some((directory) => path.startsWith(`${directory}/`));
export const inMachine = (extensions, asFile) => extensions.map((extension) => (isInMachine(extension) ? { ...extension, extensionLocation: asFile(extension.extensionLocation.path) } : extension));
