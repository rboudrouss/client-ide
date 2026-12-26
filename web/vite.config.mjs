import { join } from 'node:path';
import { defineConfig } from 'vite';
import { ISOLATION, serveFile } from './files.mjs';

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
};

export default defineConfig({
  root: import.meta.dirname,
  plugins: [vscodeStyles, files],
  resolve: { alias: { 'client-ide-wasi': join(OUT, 'unkernel/web/wasi.mjs'), 'ocaml-platform': join(SRC, 'ocaml-platform') }, dedupe: ['vscode'] },
  worker: { format: 'es' },
  build: { target: 'esnext', outDir: join(OUT, 'site'), emptyOutDir: true },
  optimizeDeps: { exclude: ['unkernel'] },
  server: { headers: ISOLATION, fs: { allow: ['..', OUT, SRC] } },
  preview: { headers: ISOLATION },
});
