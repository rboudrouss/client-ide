import { parse as findImports } from 'es-module-lexer/js';
import { transform } from 'sucrase';
import { parse } from 'sucrase/dist/esm/parser/index.js';
import { IdentifierRole } from 'sucrase/dist/esm/parser/tokenizer/index.js';

const OPTIONS = { production: true, disableESTransforms: true };
const KEYWORD_LENGTH = 'import'.length;
export const COMMONJS_EXPORTS = '$$commonJsExports';
export const NOT_COMMONJS = /import statement outside a module|Unexpected token 'export'|import\.meta/;

const withoutHashbang = (source) => source.replace(/^#!.*/, '');

function withReplacements(source, replacements) {
  const parts = [];
  let last = 0;
  for (const [start, end, text] of replacements) {
    parts.push(source.slice(last, start), text);
    last = end;
  }
  return parts.join('') + source.slice(last);
}

const ownImports = (imports) => imports.flatMap(({ type, importStart, importEnd }) => {
  if (type === 'dynamic') return [[importStart, importStart + KEYWORD_LENGTH, '$$import']];
  return type === 'import-meta' ? [[importStart, importEnd, '$$importMeta']] : [];
});

const identifierFor = (name) => (name === 'module.exports' ? COMMONJS_EXPORTS : name.replaceAll(/[^\w$]/g, '_'));
const quotedExports = (exports, source) => exports.filter(({ start }) => /["']/.test(source[start])).map(({ start, end, name }) => [start, end, identifierFor(name)]);

function withOwnRequire(source) {
  if (!/\brequire\b/.test(source)) return source;
  const { tokens } = parse(source, false, false, false);
  return withReplacements(source, tokens
    .filter(({ start, end, identifierRole: role }) => role !== null && role !== IdentifierRole.ObjectKey && source.slice(start, end) === 'require')
    .map(({ start, end, identifierRole: role }) => [start, end, IdentifierRole[role].startsWith('ObjectShorthand') ? 'require: $$require' : '$$require']));
}

export function moduleToCommonJs(original) {
  const source = withoutHashbang(original);
  const [imports, exports] = findImports(source);
  const { code } = transform(withOwnRequire(withReplacements(source, [...ownImports(imports), ...quotedExports(exports, source)].sort(([one], [other]) => one - other))), { ...OPTIONS, transforms: ['imports'] });
  return { code, imports: [...new Set(imports.filter(({ type }) => type !== 'dynamic').map(({ specifier }) => specifier).filter(Boolean))] };
}

export const withoutTypes = (source) => transform(withoutHashbang(source), { ...OPTIONS, transforms: ['typescript'] }).code;

export function withDynamicImports(original) {
  const source = withoutHashbang(original);
  return /\bimport\s*\(/.test(source) ? withReplacements(source, ownImports(findImports(source)[0])) : source;
}

const namespaces = new WeakMap();
export function asNamespace(loaded, isModule) {
  if (isModule) return loaded;
  if (loaded === null || !['object', 'function'].includes(typeof loaded)) return { __esModule: true, default: loaded };
  if (!namespaces.has(loaded)) {
    const namespace = Object.defineProperty({}, '__esModule', { value: true });
    const names = new Set(Object.getOwnPropertyNames(loaded));
    for (const name in loaded) names.add(name);
    for (const name of names) {
      if (name !== '__esModule' && name !== 'default') Object.defineProperty(namespace, name, { enumerable: true, get: () => loaded[name] });
    }
    namespaces.set(loaded, Object.defineProperty(namespace, 'default', { enumerable: true, value: loaded }));
  }
  return namespaces.get(loaded);
}
