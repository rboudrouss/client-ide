import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'vite';
import { ISOLATION, serveFile } from './files.mjs';
import { serveLive } from '../server/live.mjs';
import { createShares } from '../server/shares.mjs';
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
  configureServer: ({ middlewares, httpServer }) => serveOut(middlewares, httpServer),
  configurePreviewServer({ middlewares, httpServer, config }) {
    serveOut(middlewares, httpServer);
    middlewares.use('/assets', serveHashed(join(config.build.outDir, 'assets')));
  },
};

const serveHashed = (directory) => (request, response) => {
  response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  serveFile(directory, new URL(request.url, 'http://localhost').pathname, request, response, 'public, max-age=31536000, immutable');
};

const serveOut = (middlewares, server) => {
  serveLive(server);
  middlewares.use('/api/shares', createShares(join(OUT, 'shares')));
  middlewares.use('/wasm', serveHashed(join(OUT, 'wasm')));
  middlewares.use('/files', (request, response) => serveFile(OUT, new URL(request.url, 'http://localhost').pathname, request, response));
  for (const directory of DELIVERED) middlewares.use(`/${directory}`, (request, response) => serveFile(join(OUT, directory), new URL(request.url, 'http://localhost').pathname, request, response));
  middlewares.use('/proxy', (request, response) => proxy(request, response).catch((error) => response.writeHead(502).end(error.message)));
};

const serviceWorkers = {
  name: 'service-workers',
  apply: 'build',
  buildStart() {
    for (const name of ['service', 'ports']) this.emitFile({ type: 'chunk', id: join(import.meta.dirname, `src/service-worker/${name}.js`), fileName: `${name}-worker.js` });
  },
};

const DELIVERED = ['extensions', 'programs'];
const filesBelow = (directory) => readdirSync(directory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(directory, join(entry.parentPath, entry.name)));

const MODULE = 'virtual:machine-files';
const machineFiles = {
  name: 'machine-files',
  resolveId: (id) => (id === MODULE ? `\0${MODULE}` : undefined),
  load(id) {
    if (id !== `\0${MODULE}`) return undefined;
    const extensions = readdirSync(join(OUT, 'extensions')).filter((name) => name !== 'node_modules').map((name) => {
      const directory = join(OUT, 'extensions', name);
      return { name, manifest: JSON.parse(readFileSync(join(directory, 'package.json'))), files: filesBelow(directory) };
    });
    const files = Object.fromEntries(DELIVERED.flatMap((directory) => filesBelow(join(OUT, directory)).map((file) => [`${directory}/${file}`, statSync(join(OUT, directory, file)).size])));
    return `export const extensions = ${JSON.stringify(extensions)};\nexport const files = ${JSON.stringify(files)};\nexport const programs = ${readFileSync(join(OUT, 'programs.json'))};`;
  },
};

const machineFilesOfSite = {
  ...machineFiles,
  generateBundle() {
    for (const directory of DELIVERED) {
      for (const file of filesBelow(join(OUT, directory))) this.emitFile({ type: 'asset', fileName: `${directory}/${file}`, source: readFileSync(join(OUT, directory, file)) });
    }
  },
};

const machinePlatform = {
  name: 'extensions-for-the-machine',
  transform(code, id) {
    if (/extensionManagement\/common\/extensionGalleryService\.js/.test(id)) {
      return code.replace(/const CURRENT_TARGET_PLATFORM = .*;/, "const CURRENT_TARGET_PLATFORM = 'alpine-arm64';");
    }
    if (/extensionManagement\/common\/extensionManagement\.js/.test(id)) {
      return code.replace('extensionTargetPlatform === productTargetPlatform', "[productTargetPlatform, 'linux-arm64', 'web'].includes(extensionTargetPlatform)");
    }
    return undefined;
  },
};

const assetFileNames = ({ names }) => `${names.some((name) => /ExtensionHostIframe/.test(name)) ? 'extensions-host' : 'assets'}/[name]-[hash][extname]`;

export default defineConfig({
  root: import.meta.dirname,
  plugins: [vscodeStyles, files, serviceWorkers, machineFilesOfSite, machinePlatform],
  resolve: { alias: { 'unkernel/web': join(OUT, 'unkernel/package/dist/web.mjs'), 'client-ide-guest': join(OUT, 'unkernel'), 'client-ide-wasi': join(OUT, 'unkernel/web/wasi.mjs'), 'nix-ide': join(SRC, 'nix-ide/extension'), 'ocaml-platform': join(SRC, 'ocaml-platform'), unpack: join(OUT, 'unpack'), 'client-ide-node': join(OUT, 'node'), 'unkernel-source': join(SRC, 'unkernel/js') }, dedupe: ['vscode'] },
  worker: { format: 'es', plugins: () => [machineFiles] },
  build: { target: 'esnext', assetsInlineLimit: (path) => (/\/resources\/.*\.js$/.test(path) ? false : undefined), outDir: process.env.SITE_OUT ?? join(OUT, 'site'), emptyOutDir: true, rolldownOptions: { input: ['index.html', 'ports.html'].map((page) => join(import.meta.dirname, page)), output: { assetFileNames } } },
  optimizeDeps: { exclude: ['unkernel'] },
  server: { headers: { ...ISOLATION, 'Service-Worker-Allowed': '/' }, fs: { allow: ['..', OUT, SRC] } },
  preview: { headers: { ...ISOLATION, 'Cross-Origin-Resource-Policy': 'cross-origin' } },
});
