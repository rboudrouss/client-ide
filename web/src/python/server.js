import { FileChangeType, FileType } from '@codingame/monaco-vscode-files-service-override';
import serverUrl from 'browser-basedpyright/dist/pyright.worker.js?url';
import { LanguageClient, RevealOutputChannelOn } from 'vscode-languageclient/browser';
import * as vscode from 'vscode';
import ipython from './ipython.pyi?raw';
import { onDidInstallModules, proposeModulesInEditor } from './modules.js';
import { importsOf, InstalledPackages } from './packages.js';

const LANGUAGE = 'python';
const SOURCE = /\.pyi?$/;
const CONFIGURATION = /\/(pyrightconfig\.json|pyproject\.toml)$/;
const SKIPPED_DIRECTORY = /^(\.|__pycache__$|_build$|node_modules$|venv$)/;
const STUBS = '/usr/lib/client-ide/stubs';
const STUB_FILES = { [`${STUBS}/IPython/__init__.pyi`]: 'from typing import Any\ndef get_ipython() -> Any: ...\n', [`${STUBS}/IPython/display.pyi`]: ipython };
const PACKAGES_DELAY = 1000;

function bootWorker(mode, port, initialData) {
  const worker = new Worker(serverUrl, { name: `basedpyright-${mode}` });
  worker.addEventListener('message', (event) => {
    if (event.data.type !== 'browser/newWorker') return;
    event.stopImmediatePropagation();
    bootWorker('background', event.data.port, event.data.initialData);
  });
  worker.postMessage({ type: 'browser/boot', mode, port, initialData }, port ? [port] : []);
  return worker;
}

class PushedDiagnosticsClient extends LanguageClient {
  registerFeature(feature) {
    if (feature.registrationType?.method !== 'textDocument/diagnostic') super.registerFeature(feature);
  }
}

const isSkipped = (path) => path.split('/').some((name) => SKIPPED_DIRECTORY.test(name));

async function findFiles(files, directory, found = []) {
  for (const [name, type] of await files.readdir(directory)) {
    const resource = vscode.Uri.joinPath(directory, name);
    if (type === FileType.Directory) {
      if (!SKIPPED_DIRECTORY.test(name)) await findFiles(files, resource, found);
    } else if (SOURCE.test(name) || CONFIGURATION.test(resource.path)) found.push(resource);
  }
  return found;
}

class PythonServer {
  #packages;
  #sources = new Map();
  #versions = new Map();
  #client;
  #timer;

  constructor(guest) {
    this.#packages = new InstalledPackages(guest);
  }

  async start(sources) {
    this.#sources = new Map(sources);
    await this.#boot();
    this.#lookForPackages();
  }

  async #boot() {
    const { files, directories } = this.#packages;
    const settings = { basedpyright: { analysis: { typeCheckingMode: 'standard', extraPaths: [...directories, STUBS] } } };
    this.#versions.clear();
    this.#client = new PushedDiagnosticsClient('basedpyright', 'basedpyright', bootWorker('foreground'), {
      documentSelector: [{ scheme: 'file', language: LANGUAGE }],
      revealOutputChannelOn: RevealOutputChannelOn.Never,
      initializationOptions: { files: { ...STUB_FILES, ...files, ...Object.fromEntries(this.#sources) } },
      middleware: {
        didOpen: async (document) => this.#edited(document),
        didChange: async ({ document }) => this.#edited(document),
        didClose: async () => {},
        workspace: { configuration: ({ items }) => items.map(({ section }) => settings[section] ?? {}) },
      },
    });
    await this.#client.start();
    for (const [path, text] of this.#sources) {
      const uri = vscode.Uri.file(path).toString();
      if (SOURCE.test(path) && !this.#versions.has(uri)) this.#show(uri, text);
    }
  }

  #show(uri, text) {
    if (!this.#client.isRunning()) return undefined;
    const version = (this.#versions.get(uri) ?? 0) + 1;
    this.#versions.set(uri, version);
    return version === 1
      ? this.#client.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: LANGUAGE, version, text } })
      : this.#client.sendNotification('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] });
  }

  #edited({ uri, getText }) {
    this.#sources.set(uri.path, getText());
    this.#show(uri.toString(), getText());
  }

  changed(resource, text) {
    const uri = resource.toString();
    this.#sources.set(resource.path, text);
    if (this.#client.isRunning() && !this.#versions.has(uri)) this.#client.sendNotification('pyright/createFile', { uri, kind: 'create' });
    this.#show(uri, text);
    this.lookForPackagesLater();
  }

  deleted(resource) {
    const uri = resource.toString();
    this.#sources.delete(resource.path);
    if (!this.#versions.delete(uri) || !this.#client.isRunning()) return;
    this.#client.sendNotification('textDocument/didClose', { textDocument: { uri } });
    this.#client.sendNotification('pyright/deleteFile', { uri, kind: 'delete' });
  }

  lookForPackagesLater() {
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.#lookForPackages();
    }, PACKAGES_DELAY);
  }

  async #lookForPackages() {
    const cells = vscode.workspace.notebookDocuments.flatMap((notebook) => notebook.getCells().map(({ document }) => document.getText()));
    const local = new Set([...this.#sources.keys()].flatMap((path) => path.split('/')).map((name) => name.replace(SOURCE, '')));
    const names = new Set([...this.#sources.values(), ...cells].flatMap(importsOf).filter((name) => !local.has(name)));
    if (!await this.#packages.add(names)) return;
    await this.#client.stop();
    await this.#boot();
  }
}

export async function startPythonServer(files, root, guest) {
  const decoder = new TextDecoder();
  const read = async (resource) => decoder.decode(await files.readFile(resource));
  const isOpenInEditor = (uri) => vscode.workspace.textDocuments.some((document) => document.uri.toString() === uri);
  const server = new PythonServer(guest);
  await server.start(await Promise.all((await findFiles(files, root)).map(async (resource) => [resource.path, await read(resource)])));

  proposeModulesInEditor(guest);
  onDidInstallModules(() => server.lookForPackagesLater());
  files.onDidChangeFile((changes) => changes.forEach(async ({ type, resource }) => {
    if (!SOURCE.test(resource.path) || isSkipped(resource.path.slice(root.path.length)) || isOpenInEditor(resource.toString())) return;
    if (type === FileChangeType.DELETED) server.deleted(resource);
    else {
      const text = await read(resource).catch(() => undefined);
      if (text !== undefined) server.changed(resource, text);
    }
  }));
  vscode.workspace.onDidChangeTextDocument(({ document }) => document.languageId === LANGUAGE && server.lookForPackagesLater());
  vscode.workspace.onDidOpenTextDocument(({ languageId }) => languageId === LANGUAGE && server.lookForPackagesLater());
  vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => textEditor.document.languageId === LANGUAGE && server.lookForPackagesLater());
}
