import { FileChangeType, FileType } from '@codingame/monaco-vscode-files-service-override';
import serverUrl from 'browser-basedpyright/dist/pyright.worker.js?url';
import { LanguageClient, RevealOutputChannelOn } from 'vscode-languageclient/browser';
import * as vscode from 'vscode';

const LANGUAGE = 'python';
const SOURCE = /\.pyi?$/;
const CONFIGURATION = /\/(pyrightconfig\.json|pyproject\.toml)$/;
const SKIPPED_DIRECTORY = /^(\.|__pycache__$|_build$|node_modules$|venv$)/;
const SETTINGS = { basedpyright: { analysis: { typeCheckingMode: 'standard' } } };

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

export async function startPythonServer(files, root) {
  const decoder = new TextDecoder();
  const read = async (resource) => decoder.decode(await files.readFile(resource));
  const isOpenInEditor = (uri) => vscode.workspace.textDocuments.some((document) => document.uri.toString() === uri);
  const versions = new Map();

  const found = await findFiles(files, root);
  const contents = Object.fromEntries(await Promise.all(found.map(async (resource) => [resource.path, await read(resource)])));

  const show = (uri, text) => {
    const version = (versions.get(uri) ?? 0) + 1;
    versions.set(uri, version);
    return version === 1
      ? client.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: LANGUAGE, version, text } })
      : client.sendNotification('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] });
  };

  const client = new PushedDiagnosticsClient('basedpyright', 'basedpyright', bootWorker('foreground'), {
    documentSelector: [{ scheme: 'file', language: LANGUAGE }],
    revealOutputChannelOn: RevealOutputChannelOn.Never,
    initializationOptions: { files: contents },
    middleware: {
      didOpen: async (document) => show(document.uri.toString(), document.getText()),
      didChange: async ({ document }) => show(document.uri.toString(), document.getText()),
      didClose: async () => {},
      workspace: { configuration: ({ items }) => items.map(({ section }) => SETTINGS[section] ?? {}) },
    },
  });
  await client.start();

  for (const { path } of found) {
    const uri = vscode.Uri.file(path).toString();
    if (SOURCE.test(path) && !versions.has(uri)) show(uri, contents[path]);
  }
  files.onDidChangeFile((changes) => changes.forEach(async ({ type, resource }) => {
    const uri = resource.toString();
    if (!SOURCE.test(resource.path) || isSkipped(resource.path.slice(root.path.length)) || isOpenInEditor(uri)) return;
    if (type === FileChangeType.DELETED) {
      if (!versions.delete(uri)) return;
      client.sendNotification('textDocument/didClose', { textDocument: { uri } });
      client.sendNotification('pyright/deleteFile', { uri, kind: 'delete' });
    } else {
      const text = await read(resource).catch(() => undefined);
      if (text === undefined) return;
      if (!versions.has(uri)) client.sendNotification('pyright/createFile', { uri, kind: 'create' });
      show(uri, text);
    }
  }));
}
