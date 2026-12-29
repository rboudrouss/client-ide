const PASSIVE = new Set(['text/plain', 'image/png', 'image/jpeg', 'image/gif', 'application/vnd.code.notebook.error', 'application/vnd.code.notebook.stdout', 'application/vnd.code.notebook.stderr']);
const ACTIVE_MARKDOWN = /<[a-z!/?]|javascript:|data:/i;

const textOf = (source) => (Array.isArray(source) ? source.join('') : String(source ?? ''));
const isPassive = ({ data = {} }) => Object.keys(data).every((type) => PASSIVE.has(type));

export function isInert(notebook) {
  try {
    const { cells } = JSON.parse(notebook);
    return cells.every(({ cell_type: type, source, outputs = [], attachments }) =>
      !attachments && (type === 'code' ? outputs.every(isPassive) : !ACTIVE_MARKDOWN.test(textOf(source))));
  } catch {
    return false;
  }
}
