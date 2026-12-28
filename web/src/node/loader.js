import { dirname, extname, join, resolve } from '@jspm/core/nodelibs/path';
import { asNamespace, moduleToCommonJs, NOT_COMMONJS, withDynamicImports } from './esm.js';

const REQUIRED = new Set(['node', 'require', 'module-sync', 'default']);
const IMPORTED = new Set(['node', 'import', 'module-sync', 'default']);
const EXTENSIONS = ['.js', '.json', '.node', '.cjs', '.mjs'];
const PARAMETERS = ['exports', 'require', 'module', '__filename', '__dirname', '__import', '__require', '__importMeta'];

export class Loader {
  #fs;
  #modules;
  #globals;
  #external;
  #packages = new Map();
  #kinds = new Map();
  cache = Object.create(null);
  main;

  constructor({ fs, modules, globals, external = () => undefined }) {
    this.#fs = fs;
    this.#modules = modules;
    this.#globals = globals;
    this.#external = external;
  }

  #kind(path) {
    if (!this.#kinds.has(path)) {
      const status = this.#fs.statSync(path, { throwIfNoEntry: false });
      const kind = status && (status.isDirectory() ? 'directory' : 'file');
      if (!kind) return undefined;
      this.#kinds.set(path, kind);
    }
    return this.#kinds.get(path);
  }

  #package(directory) {
    if (!this.#packages.has(directory)) {
      const path = join(directory, 'package.json');
      this.#packages.set(directory, this.#kind(path) ? JSON.parse(this.#fs.readFileSync(path, 'utf8')) : undefined);
    }
    return this.#packages.get(directory);
  }

  #file(path) {
    if (this.#kind(path) === 'file') return path;
    return EXTENSIONS.map((extension) => path + extension).find((candidate) => this.#kind(candidate) === 'file');
  }

  #path(path) {
    const file = this.#file(path);
    if (file || this.#kind(path) !== 'directory') return file;
    const main = this.#package(path)?.main;
    return (main && (this.#file(join(path, main)) ?? this.#file(join(path, main, 'index')))) ?? this.#file(join(path, 'index'));
  }

  #condition(target, conditions) {
    if (typeof target === 'string' || target === null) return target;
    if (Array.isArray(target)) return target.map((item) => this.#condition(item, conditions)).find(Boolean);
    for (const [condition, value] of Object.entries(target)) {
      const found = conditions.has(condition) ? this.#condition(value, conditions) : undefined;
      if (found) return found;
    }
    return undefined;
  }

  #mapped(map, key, conditions) {
    if (key in map) return this.#condition(map[key], conditions);
    const patterns = Object.keys(map).filter((pattern) => pattern.includes('*')).sort((a, b) => b.length - a.length);
    for (const pattern of patterns) {
      const [start, end] = pattern.split('*');
      if (key.startsWith(start) && key.endsWith(end) && key.length >= start.length + end.length) {
        return this.#condition(map[pattern], conditions)?.replaceAll('*', key.slice(start.length, key.length - end.length));
      }
    }
    return undefined;
  }

  #exported(directory, subpath, conditions) {
    const { exports } = this.#package(directory) ?? {};
    if (exports === undefined) return undefined;
    const map = typeof exports === 'object' && !Array.isArray(exports) && Object.keys(exports).some((key) => key.startsWith('.')) ? exports : { '.': exports };
    const target = this.#mapped(map, `.${subpath}`, conditions);
    return target && this.#file(join(directory, target));
  }

  * #parents(directory) {
    for (let current = directory; ; current = dirname(current)) {
      yield current;
      if (current === '/') return;
    }
  }

  resolve(request, from, conditions = REQUIRED) {
    const directory = dirname(from);
    const found = this.#find(request, directory, conditions);
    if (found) return this.#fs.realpathSync(found);
    throw Object.assign(new Error(`Cannot find module '${request}'\nRequire stack:\n- ${from}`), { code: 'MODULE_NOT_FOUND', requireStack: [from] });
  }

  #find(request, directory, conditions) {
    if (request.startsWith('file:')) return this.#path(decodeURIComponent(new URL(request).pathname));
    if (/^(\.{0,2}\/|\.{1,2}$)/.test(request)) return this.#path(resolve(directory, request));
    if (request.startsWith('#')) {
      const scope = [...this.#parents(directory)].find((parent) => this.#package(parent));
      const target = scope && this.#mapped(this.#package(scope).imports ?? {}, request, conditions);
      return target && (target.startsWith('.') ? this.#file(join(scope, target)) : this.#find(target, scope, conditions));
    }
    const [, name, subpath] = /^((?:@[^/]+\/)?[^/]+)(.*)$/.exec(request);
    for (const parent of this.#parents(directory)) {
      const root = join(parent, 'node_modules', name);
      if (this.#kind(root) !== 'directory') continue;
      const file = this.#exported(root, subpath, conditions) ?? this.#path(root + subpath);
      if (file) return file;
    }
    return undefined;
  }

  builtin(request) {
    const name = request.replace(/^node:/, '');
    if (Object.hasOwn(this.#modules, name)) return this.#modules[name];
    if (request.startsWith('node:')) throw Object.assign(new Error(`No such built-in module: ${request}`), { code: 'ERR_UNKNOWN_BUILTIN_MODULE' });
    return undefined;
  }

  #modulesLoaded = new Set();

  #isModule(filename) {
    if (extname(filename) !== '.js') return extname(filename) === '.mjs';
    const scope = [...this.#parents(dirname(filename))].find((parent) => this.#package(parent));
    return scope !== undefined && this.#package(scope).type === 'module';
  }

  #importFrom(filename) {
    return (request) => {
      const provided = this.builtin(request) ?? this.#external(request, filename);
      if (provided) return asNamespace(provided, false);
      const path = this.resolve(request, filename, IMPORTED);
      return asNamespace(this.load(path), this.#modulesLoaded.has(path));
    };
  }

  requireFrom(filename) {
    const require = (request) => this.builtin(request) ?? this.#external(request, filename) ?? this.load(this.resolve(request, filename));
    require.resolve = (request, options) => {
      if (this.builtin(request)) return request;
      const origins = options?.paths?.map((path) => join(path, 'noop.js')) ?? [filename];
      const found = origins.map((origin) => this.#find(request, dirname(origin), REQUIRED)).find(Boolean);
      return found ? this.#fs.realpathSync(found) : this.resolve(request, origins[0] ?? filename);
    };
    require.resolve.paths = (request) => (request.startsWith('.') ? [dirname(filename)] : [...this.#parents(dirname(filename))].map((parent) => join(parent, 'node_modules')));
    require.cache = this.cache;
    require.main = this.main;
    require.extensions = { '.js': undefined, '.json': undefined, '.node': undefined };
    return require;
  }

  #create(filename) {
    return { id: filename, filename, path: dirname(filename), exports: {}, loaded: false, children: [], paths: [], require: undefined };
  }

  load(filename) {
    if (this.cache[filename]) return this.cache[filename].exports;
    if (extname(filename) === '.node') throw Object.assign(new Error(`${filename}: native modules cannot be loaded in a browser`), { code: 'ERR_DLOPEN_FAILED' });
    const module = this.#create(filename);
    this.cache[filename] = module;
    try {
      const source = this.#fs.readFileSync(filename, 'utf8');
      if (extname(filename) === '.json') module.exports = JSON.parse(source);
      else this.#run(module, source);
      module.loaded = true;
    } catch (error) {
      delete this.cache[filename];
      throw error;
    }
    return module.exports;
  }

  #compile(filename, source) {
    const commonJs = () => withDynamicImports(source.replace(/^#!.*/, ''));
    const build = (code) => new Function(...Object.keys(this.#globals), `return function (${PARAMETERS.join(', ')}) { ${code}\n};\n//# sourceURL=${filename}`);
    if (!this.#isModule(filename)) {
      try {
        return build(commonJs());
      } catch (error) {
        if (!NOT_COMMONJS.test(error.message)) throw error;
      }
    }
    this.#modulesLoaded.add(filename);
    return build(moduleToCommonJs(source));
  }

  #run(module, source) {
    const { filename, path } = module;
    const wrapper = this.#compile(filename, source)(...Object.values(this.#globals));
    const require = this.requireFrom(filename);
    const importNow = this.#importFrom(filename);
    module.require = require;
    const isModule = this.#modulesLoaded.has(filename);
    const importMeta = { url: `file://${encodeURI(filename)}`, filename, dirname: path, main: module === this.main, resolve: (request) => `file://${encodeURI(this.resolve(request, filename, IMPORTED))}` };
    wrapper.call(isModule ? undefined : module.exports, module.exports, isModule ? importNow : require, module, filename, path, async (request) => importNow(String(request)), require, importMeta);
  }

  runMain(script) {
    const filename = this.resolve(resolve('/', script), '/');
    const module = this.#create(filename);
    this.main = module;
    this.cache[filename] = module;
    this.#run(module, this.#fs.readFileSync(filename, 'utf8'));
    module.loaded = true;
  }

  evaluate(source) {
    this.main = this.#create('/[eval]');
    this.#run(this.main, source);
  }
}
