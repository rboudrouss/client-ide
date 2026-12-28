import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'vite';
import { ISOLATION, serveFile } from './files.mjs';
import { proxy } from './proxy.mjs';

const { OUT, SRC } = process.env;

const vscodeStyles = {
  name: 'vscode-styles-as-strings',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved && /node_modules\/.*(@codingame|vscode|monaco-editor).*\.css$/.test(resolved.id)
      ? { ...resolved, id: `${resolved.id}?inline` }
      : undefined;
  },
};

const files = {
  name: 'files',
  configureServer: ({ middlewares }) => serveOut(middlewares),
  configurePreviewServer: ({ middlewares }) => serveOut(middlewares),
};

const serveOut = (middlewares) => {
  middlewares.use('/files', (request, response) => serveFile(OUT, new URL(request.url, 'http://localhost').pathname, request, response));
  middlewares.use('/extensions', (request, response) => serveFile(BUILT, new URL(request.url, 'http://localhost').pathname, request, response));
  middlewares.use('/proxy', (request, response) => proxy(request, response).catch((error) => response.writeHead(502).end(error.message)));
};

const serviceWorker = {
  name: 'service-worker',
  apply: 'build',
  buildStart() {
    this.emitFile({ type: 'chunk', id: join(import.meta.dirname, 'src/service-worker/index.js'), fileName: 'service-worker.js' });
  },
};

const BUILT = join(OUT, 'extensions');
const extensionFiles = (name) => readdirSync(join(BUILT, name), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(join(BUILT, name), join(entry.parentPath, entry.name)));

const MODULE = 'virtual:machine-extensions';
const machineExtensions = {
  name: 'machine-extensions',
  resolveId: (id) => (id === MODULE ? `\0${MODULE}` : undefined),
  load(id) {
    if (id !== `\0${MODULE}`) return undefined;
    const extensions = readdirSync(BUILT).map((name) => ({ name, manifest: JSON.parse(readFileSync(join(BUILT, name, 'package.json'))), files: extensionFiles(name) }));
    return `export default ${JSON.stringify(extensions)};`;
  },
  generateBundle() {
    for (const name of readdirSync(BUILT)) {
      for (const file of extensionFiles(name)) this.emitFile({ type: 'asset', fileName: `extensions/${name}/${file}`, source: readFileSync(join(BUILT, name, file)) });
    }
  },
};

const COMPATIBLE = `(['web', productTargetPlatform].includes(extensionTargetPlatform)
  || (extensionTargetPlatform === 'linux-arm64' && !allTargetPlatforms.includes('alpine-arm64')))`;
const UNIVERSAL = 'extensionTargetPlatform === TargetPlatform.UNIVERSAL';
const machinePlatform = {
  name: 'extensions-for-the-machine',
  transform(code, id) {
    if (/extensionManagement\/common\/extensionGalleryService\.js/.test(id)) {
      return code.replace(/const CURRENT_TARGET_PLATFORM = .*;/, "const CURRENT_TARGET_PLATFORM = 'alpine-arm64';");
    }
    if (/extensionManagement\/common\/extensionManagement\.js/.test(id)) {
      return code
        .replace('extensionTargetPlatform === productTargetPlatform', COMPATIBLE)
        .replace(UNIVERSAL, `${UNIVERSAL} && !['alpine-arm64', 'linux-arm64'].some((platform) => allTargetPlatforms.includes(platform))`);
    }
    return undefined;
  },
};

export default defineConfig({
  root: import.meta.dirname,
  plugins: [vscodeStyles, files, serviceWorker, machineExtensions, machinePlatform],
  resolve: { alias: { 'client-ide-wasi': join(OUT, 'unkernel/web/wasi.mjs'), 'ocaml-platform': join(SRC, 'ocaml-platform') }, dedupe: ['vscode'] },
  worker: { format: 'es' },
  build: { target: 'esnext', outDir: process.env.SITE_OUT ?? join(OUT, 'site'), emptyOutDir: true },
  optimizeDeps: { exclude: ['unkernel'] },
  server: { headers: { ...ISOLATION, 'Service-Worker-Allowed': '/' }, fs: { allow: ['..', OUT, SRC] } },
  preview: { headers: ISOLATION },
});
