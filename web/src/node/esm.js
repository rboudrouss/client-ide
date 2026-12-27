import { transform } from 'sucrase';

const OWN_REQUIRE = /(?<![.\w$'"`-])require(?=\s*[(=.,;)?&|!:])/g;
const DYNAMIC_IMPORT = /\b(await|return|=>|=|\(|,)(\s*)import\(/g;
export const NOT_COMMONJS = /import statement outside a module|Unexpected token 'export'|import\.meta/;

export function moduleToCommonJs(source) {
  const renamed = source.replace(OWN_REQUIRE, '__require').replace(/\bimport\.meta\b/g, '__importMeta');
  const { code } = transform(renamed, { transforms: ['imports'], production: true, disableESTransforms: true });
  return code;
}

export const withDynamicImports = (source) => source.replace(DYNAMIC_IMPORT, '$1$2__import(');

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
