import { dirname, extname, join, resolve } from '@jspm/core/nodelibs/path';
import { asNamespace, COMMONJS_EXPORTS, moduleToCommonJs, NOT_COMMONJS, withDynamicImports, withoutTypes } from './esm.js';
import { ModuleHooks } from './module-hooks.js';

const [REQUIRED, IMPORTED] = ['require', 'import'];
const CONDITIONS = ['node', 'module-sync', 'default'];
const EXTENSIONS = ['.js', '.json', '.node', '.cjs', '.mjs'];
const TYPESCRIPT = /^\.[cm]?ts$/;
const COMMONJS_PARAMETERS = ['exports', 'require', 'module', '__filename', '__dirname', '$$import'];
const MODULE_PARAMETERS = ['exports', 'require', '$$import', '$$require', '$$importMeta', '$$done'];
const evaluateGlobally = globalThis.eval;
const AsyncFunction = (async () => {}).constructor;
const ON_LINUX = new Set(['node:sqlite', 'node:sea', 'node:inspector/promises']);
const fromUrl = (url) => decodeURIComponent(new URL(url).pathname);
const DATA_URL = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s;
const contentOf = (url) => {
  const [, , parameters, body] = DATA_URL.exec(url);
  return parameters.endsWith(';base64') ? textOf(Uint8Array.fromBase64(decodeURIComponent(body))) : decodeURIComponent(body);
};
const textOf = (source) => (typeof source === 'string' ? source : new TextDecoder().decode(source));
const toUrl = (path) => `file://${encodeURI(path).replace(/[?#]/g, encodeURIComponent)}`;

const createModuleClass = (loader) => class Module {
  static _cache = loader.cache;
  static _extensions = loader.extensions;
  static _pathCache = Object.create(null);
  static _nodeModulePaths = (directory) => loader.modulePaths(directory);
  static _findPath = (request, directories) => loader.findIn(request, directories);
  static _load = (request, parent) => {
    const wanted = loader.redirected(request, parent?.filename);
    return loader.provided(wanted, parent?.filename) ?? loader.load(Module._resolveFilename(wanted, parent));
  };
  static _resolveFilename = (request, parent, _, { paths } = {}) => {
    if (loader.builtin(request)) return request;
    const from = parent?.filename ?? '/noop.js';
    if (!paths) return loader.resolve(request, from);
    return loader.findFrom(request, paths) ?? loader.resolve(request, paths[0] ? join(paths[0], 'noop.js') : from);
  };

  exports = {};
  loaded = false;
  children = [];
  filename = null;

  constructor(id = '', parent = undefined) {
    this.id = id;
    this.path = dirname(id);
    this.parent = parent;
    this.paths = loader.modulePaths(this.path);
  }

  require(request) {
    return Module._load(request, this);
  }

  _compile(source, filename) {
    this.filename ??= filename;
    return loader.compile(this, source, filename);
  }
};

export class Loader {
  #fs;
  #modules;
  #globals;
  #external;
  #useLinux;
  #loadNative;
  #conditions;
  #packages = new Map();
  #listings;
  #required = new Map();
  #imported = new Map();
  cache = Object.create(null);
  hooks = new ModuleHooks();
  #invented = new Set();
  #formats = new Map();
  main;
  #mainPath;
  #defaults = {
    '.js': (module, filename) => this.compile(module, this.#fs.readFileSync(filename, 'utf8'), filename),
    '.json': (module, filename) => { module.exports = JSON.parse(this.#fs.readFileSync(filename, 'utf8')); },
    '.node': (_, filename) => this.load(filename),
  };
  extensions = { ...this.#defaults };

  Module = createModuleClass(this);

  constructor({ listings, fs, modules, globals, conditions, external = () => undefined, useLinux = () => {}, loadNative = () => undefined }) {
    this.#fs = fs;
    this.#conditions = Object.fromEntries([REQUIRED, IMPORTED].map((way) => [way, new Set([way, ...CONDITIONS, ...conditions])]));
    this.#listings = listings;
    this.#modules = modules;
    this.#globals = { ...globals, Function: this.Function };
    this.#external = external;
    this.#useLinux = useLinux;
    this.#loadNative = loadNative;
  }

  #package(directory) {
    const path = join(directory, 'package.json');
    if (!this.#packages.has(directory) && this.#listings.kind(path)) this.#packages.set(directory, JSON.parse(this.#fs.readFileSync(path, 'utf8')));
    return this.#packages.get(directory);
  }

  #file(path) {
    if (this.#listings.kind(path) === 'file') return path;
    return EXTENSIONS.map((extension) => path + extension).find((candidate) => this.#listings.kind(candidate) === 'file');
  }

  #path(path) {
    const file = this.#file(path);
    if (file || this.#listings.kind(path) !== 'directory') return file;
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
    for (let current = resolve('/', directory); ; current = dirname(current)) {
      yield current;
      if (current === '/') return;
    }
  }

  modulePaths(directory) {
    return [...this.#parents(directory)].map((parent) => join(parent, 'node_modules'));
  }

  #urlOf(filename) {
    return this.#invented.has(filename) ? filename : toUrl(filename);
  }

  redirected(request, from = '/noop.js', way = REQUIRED) {
    if (way === IMPORTED && DATA_URL.test(request)) this.#invented.add(request);
    if (!this.hooks.canResolve) return request;
    const context = { parentURL: this.#urlOf(from), importAttributes: way === IMPORTED ? {} : undefined, conditions: [...this.#conditions[way]] };
    const { url, format } = this.hooks.resolve(request, context, (specifier) => ({ url: this.#addressOf(specifier, from, way) }));
    if (!/^(node|file):/.test(url) && !this.provided(url, from)) this.#invented.add(url);
    if (format) this.#formats.set(url.startsWith('file:') ? fromUrl(url) : url, format);
    return url;
  }

  #addressOf(specifier, from, way) {
    if (this.builtin(specifier)) return `node:${specifier.replace(/^node:/, '')}`;
    return this.#external(specifier, from) ? specifier : this.#urlOf(this.resolve(specifier, from, way));
  }

  resolve(request, from, way = REQUIRED) {
    if (this.#invented.has(request)) return request;
    const directory = dirname(from);
    const known = way === REQUIRED ? this.#required : this.#imported;
    const key = `${directory}\0${request}`;
    if (known.has(key)) return known.get(key);
    const found = this.#find(request, directory, this.#conditions[way]);
    if (found) {
      known.set(key, this.#listings.realpath(found));
      return known.get(key);
    }
    if (way === IMPORTED && /^[a-z][a-z+.-]+:/i.test(request)) throw Object.assign(new Error(`Only URLs with a scheme in: file, data, and node are supported by the default ESM loader. Received protocol '${/^[^:]*:/.exec(request)[0]}'`), { code: 'ERR_UNSUPPORTED_ESM_URL_SCHEME' });
    throw Object.assign(new Error(`Cannot find module '${request}'${from.endsWith('/') ? '' : `\nRequire stack:\n- ${from}`}`), { code: way === REQUIRED ? 'MODULE_NOT_FOUND' : 'ERR_MODULE_NOT_FOUND', requireStack: [from] });
  }

  #find(request, directory, conditions) {
    if (request.startsWith('file:')) return this.#path(fromUrl(request));
    if (/^(\.{0,2}\/|\.{1,2}$)/.test(request)) return this.#path(resolve(directory, request));
    if (request.startsWith('#')) {
      const scope = [...this.#parents(directory)].find((parent) => this.#package(parent));
      const target = scope && this.#mapped(this.#package(scope).imports ?? {}, request, conditions);
      return target && (target.startsWith('.') ? this.#file(join(scope, target)) : this.#find(target, scope, conditions));
    }
    const [, name, subpath] = /^((?:@[^/]+\/)?[^/]+)(.*)$/.exec(request);
    for (const parent of this.#parents(directory)) {
      const root = join(parent, 'node_modules', name);
      if (this.#listings.kind(root) !== 'directory') continue;
      const file = this.#exported(root, subpath, conditions) ?? this.#path(root + subpath);
      if (file) return file;
    }
    return undefined;
  }

  builtin(request) {
    if (Object.hasOwn(this.#modules, request)) return this.#modules[request];
    if (ON_LINUX.has(request)) this.#useLinux();
    const name = request.replace(/^node:/, '');
    if (Object.hasOwn(this.#modules, name)) return this.#modules[name];
    if (request.startsWith('node:')) throw Object.assign(new Error(`No such built-in module: ${request}`), { code: 'ERR_UNKNOWN_BUILTIN_MODULE' });
    return undefined;
  }

  #notCommonJs = new WeakSet();
  #modulesLoaded = new Set();
  #unfinished = new Map();

  #formatOf(filename) {
    if (this.#invented.has(filename)) return /^data:application\/json/.test(filename) ? 'json' : 'module';
    const extension = extname(filename);
    if (extension === '.json') return 'json';
    return (this.#isModule(filename) ? 'module' : 'commonjs') + (TYPESCRIPT.test(extension) ? '-typescript' : '');
  }

  #read(filename) {
    const context = { format: this.#formats.get(filename) ?? this.#formatOf(filename), importAttributes: undefined, conditions: [...this.#conditions[REQUIRED]] };
    const { source, format } = this.hooks.load(this.#urlOf(filename), context, (url, { format: expected }) => ({ source: DATA_URL.test(url) ? contentOf(url) : this.#fs.readFileSync(fromUrl(url), 'utf8'), format: expected }));
    return { source: textOf(source), format: format ?? context.format };
  }

  #isModule(filename) {
    const extension = extname(filename);
    if (extension === '.mjs' || extension === '.mts') return true;
    if (!['.js', '.ts', ''].includes(extension)) return false;
    const scope = [...this.#parents(dirname(filename))].find((parent) => this.#package(parent));
    return scope !== undefined && this.#package(scope).type === 'module';
  }

  provided(request, filename) {
    return this.builtin(request) ?? this.#external(request, filename);
  }

  #importFrom(filename, redirections) {
    return (imported) => {
      const request = redirections.get(imported) ?? imported;
      const provided = this.provided(request, filename);
      if (provided) return asNamespace(provided, false);
      const path = this.resolve(request, filename, IMPORTED);
      return asNamespace(this.load(path, filename), this.#modulesLoaded.has(path));
    };
  }

  #importLater(filename) {
    return async (imported) => {
      const request = this.redirected(String(imported), filename, IMPORTED);
      const provided = this.provided(request, filename);
      if (provided) return asNamespace(provided, false);
      const path = this.resolve(request, filename, IMPORTED);
      await this.#evaluate(path);
      return asNamespace(this.cache[path].exports, this.#modulesLoaded.has(path));
    };
  }

  findIn(request, directories) {
    const found = directories.map((directory) => this.#path(resolve(directory, request))).find(Boolean);
    return found ? this.#listings.realpath(found) : false;
  }

  findFrom(request, directories) {
    const found = directories.map((directory) => this.#find(request, directory, this.#conditions[REQUIRED])).find(Boolean);
    return found && this.#listings.realpath(found);
  }

  requireFrom(filename, module = this.#create(filename)) {
    const require = (request) => module.require(request);
    require.resolve = (request, options) => this.Module._resolveFilename(request, module, false, options);
    require.resolve.paths = (request) => (request.startsWith('.') ? [dirname(filename)] : this.modulePaths(dirname(filename)));
    require.cache = this.cache;
    require.main = this.main;
    require.extensions = this.extensions;
    return require;
  }

  #create(filename) {
    return Object.assign(new this.Module(filename), { filename });
  }

  load(filename, importer) {
    const evaluation = this.#evaluate(filename, importer);
    if (evaluation && !importer) {
      evaluation.catch(() => {});
      throw Object.assign(new Error(`require() cannot be used on an ES module with top-level await: ${filename}`), { code: 'ERR_REQUIRE_ASYNC_MODULE' });
    }
    const { exports } = this.cache[filename];
    return !importer && Object.hasOwn(Object(exports), COMMONJS_EXPORTS) ? exports[COMMONJS_EXPORTS] : exports;
  }

  #evaluate(filename, importer) {
    if (this.cache[filename]) {
      const unfinished = this.#unfinished.get(filename);
      return unfinished && !this.#isWaitingFor(filename, importer) ? unfinished.evaluation : undefined;
    }
    const module = this.#create(filename);
    if (filename === this.#mainPath) this.main = module;
    this.cache[filename] = module;
    const forget = (error) => {
      delete this.cache[filename];
      this.#unfinished.delete(filename);
      throw error;
    };
    try {
      const extension = extname(filename);
      const load = this.extensions[extension] ?? this.extensions['.js'];
      if (load !== this.#defaults[extension] && load !== this.#defaults['.js']) {
        load(module, filename);
        module.loaded = true;
        return undefined;
      }
      if (extension === '.node') {
        const loaded = this.#loadNative(filename);
        if (loaded) {
          module.exports = loaded;
          module.loaded = true;
          return undefined;
        }
        this.#useLinux();
        throw Object.assign(new Error(`${filename}: native modules cannot be loaded in a browser`), { code: 'ERR_DLOPEN_FAILED' });
      }
      const { source, format } = this.#read(filename);
      if (format === 'json') {
        module.exports = JSON.parse(source);
        module.loaded = true;
        return undefined;
      }
      this.#unfinished.set(filename, { importer });
      const evaluation = this.#run(module, format.endsWith('-typescript') ? withoutTypes(source) : source, format.startsWith('module'));
      if (!evaluation) {
        this.#unfinished.delete(filename);
        return undefined;
      }
      const finished = evaluation.then(() => { this.#unfinished.delete(filename); }, forget);
      this.#unfinished.get(filename).evaluation = finished;
      return finished;
    } catch (error) {
      return forget(error);
    }
  }

  #isWaitingFor(filename, importer) {
    for (let current = importer; current; current = this.#unfinished.get(current)?.importer) if (current === filename) return true;
    return false;
  }

  compile(module, source, filename) {
    let wrapper;
    try {
      wrapper = this.#build(COMMONJS_PARAMETERS, withDynamicImports(source), filename);
    } catch (error) {
      if (NOT_COMMONJS.test(error.message)) this.#notCommonJs.add(error);
      throw error;
    }
    module.filename ??= filename;
    const require = this.requireFrom(filename, module);
    return wrapper.call(module.exports, module.exports, require, module, filename, dirname(filename), this.#importLater(filename));
  }

  #build(parameters, code, filename, isAsync) {
    return evaluateGlobally(`(function (${Object.keys(this.#globals).join(', ')}) { return ${isAsync ? 'async ' : ''}function (${parameters.join(', ')}) { ${code}\n}; })\n//# sourceURL=${filename}`)(...Object.values(this.#globals));
  }

  #run(module, source, isModule) {
    if (!isModule) {
      try {
        module._compile(source, module.filename);
        module.loaded = true;
        return undefined;
      } catch (error) {
        if (!this.#notCommonJs.has(error)) throw error;
      }
    }
    return this.#runModule(module, source);
  }

  #runModule(module, source) {
    const { filename, path } = module;
    this.#modulesLoaded.add(filename);
    const { code, imports } = moduleToCommonJs(source);
    const isAsync = /\bawait\b/.test(code);
    const wrapper = this.#build(MODULE_PARAMETERS, isAsync ? `{ ${code}\n;$$done(); }` : `{ ${code}\n}`, filename, isAsync);
    const importMeta = { url: this.#urlOf(filename), filename, dirname: path, main: module === this.main, resolve: (request) => (this.builtin(request) ? request : toUrl(this.resolve(request, filename, IMPORTED))) };
    const done = () => { module.loaded = true; };
    const redirections = new Map(imports.map((request) => [request, this.redirected(request, filename, IMPORTED)]));
    const evaluate = () => {
      const evaluation = wrapper.call(undefined, module.exports, this.#importFrom(filename, redirections), this.#importLater(filename), this.requireFrom(filename, module), importMeta, done);
      if (!isAsync) done();
      return module.loaded ? undefined : evaluation;
    };
    const waiting = [...redirections.values()].filter((request) => !this.provided(request, filename)).map((request) => this.resolve(request, filename, IMPORTED));
    const proceed = () => {
      while (waiting.length) {
        const evaluation = this.#evaluate(waiting.shift(), filename);
        if (evaluation) return evaluation.then(proceed);
      }
      return evaluate();
    };
    return proceed();
  }

  Function = this.#evaluating(Function, '');
  AsyncFunction = this.#evaluating(AsyncFunction, 'async ');

  #evaluating(constructor, prefix) {
    return new Proxy(constructor, {
      apply: (_, __, parameters) => this.#newFunction(parameters, prefix),
      construct: (_, parameters) => this.#newFunction(parameters, prefix),
    });
  }

  replaceConstructors() {
    Object.defineProperty(AsyncFunction.prototype, 'constructor', { value: this.AsyncFunction, configurable: true });
  }

  #newFunction(parameters, prefix) {
    const body = String(parameters.at(-1) ?? '');
    const scope = { ...this.#globals };
    const isImporting = /\bimport\s*\(/.test(body);
    if (isImporting) {
      const [, caller = '/'] = /[( ](\/[^\n]*?):\d+:\d+\)?$/m.exec(new Error().stack) ?? [];
      scope.$$import = this.#importLater(caller);
    }
    return evaluateGlobally(`(function (${Object.keys(scope).join(', ')}) { return ${prefix}function anonymous(${parameters.slice(0, -1).join(', ')}\n) {\n${isImporting ? withDynamicImports(body) : body}\n}; })`)(...Object.values(scope));
  }

  import = (request, directory) => this.#importLater(join(directory, 'noop.js'))(request);

  runMain(script) {
    this.#mainPath = this.resolve(resolve('/', script), '/');
    return this.#evaluate(this.#mainPath);
  }

  evaluate(source, { directory = '/', isModule = false } = {}) {
    this.main = this.#create(join(directory, '[eval]'));
    return this.#run(this.main, source, isModule);
  }

  evaluateScript(source, directory) {
    const filename = join(directory, '[eval]');
    this.main = this.#create(filename);
    const own = { Function: this.Function, require: this.requireFrom(filename, this.main), module: this.main, exports: this.main.exports, __filename: '[eval]', __dirname: '.', $$import: this.#importLater(filename) };
    const { global } = this.#globals;
    const scope = new Proxy(own, {
      has: (_, name) => name !== 'eval' && (name in own || name in global || Object.hasOwn(this.#modules, name)),
      get: (_, name) => own[name] ?? global[name] ?? this.#modules[name],
      set: (_, name, value) => Reflect.set(global, name, value),
    });
    try {
      return new Function('$$scope', '$$source', 'with ($$scope) { return eval($$source); }')(scope, `${withDynamicImports(source)}\n//# sourceURL=[eval]`);
    } catch (error) {
      if (!NOT_COMMONJS.test(error.message) && !/await is only valid/.test(error.message)) throw error;
      return this.evaluate(source, { directory, isModule: true });
    }
  }
}
