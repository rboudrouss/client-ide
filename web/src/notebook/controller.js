import { getService, INotebookService } from '@codingame/monaco-vscode-api';
import { Codicon } from '@codingame/monaco-vscode-api/vscode/vs/base/common/codicons';
import { MenuId } from '@codingame/monaco-vscode-api/vscode/vs/platform/actions/common/actions';
import { ContextKeyExpr } from '@codingame/monaco-vscode-api/vscode/vs/platform/contextkey/common/contextkey';
import { dirname } from '@jspm/core/nodelibs/path';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { HOME } from '../environment.js';
import { PROJECT } from '../projects/current.js';
import { needsLinux, proposeModules } from '../python/modules.js';
import { Kernel } from './kernel.js';
import { CellOutput } from './output.js';
import './trust.js';

const TYPE = 'jupyter-notebook';
const LANGUAGE = 'python';
const DEFAULT_PYTHON = 'python';
const LINUX_PYTHON = '/usr/bin/python3';
const IS_NOTEBOOK = ContextKeyExpr.equals('notebookType', TYPE);
const NAME = /[\w.]+/;

const FIND_ENVIRONMENT = `
  until ls "$PWD/.venv/bin/python" "$PWD/venv/bin/python" 2>/dev/null | head -1 | grep . || [ "$PWD" = / ]; do cd ..; done`;

const directoryOf = ({ uri }) => (uri.scheme === 'file' && uri.path.startsWith(`${HOME}/`) ? dirname(uri.path) : PROJECT);

class Session {
  #guest;
  #notebook;
  #kernel;
  #prepared;
  #program;
  #count = 0;

  constructor(guest, notebook) {
    this.#guest = guest;
    this.#notebook = notebook;
  }

  async #environment() {
    if (this.#program) return this.#program;
    const { stdout } = await (await this.#guest).exec('sh', ['-c', FIND_ENVIRONMENT], { cwd: directoryOf(this.#notebook) });
    return stdout.trim() || undefined;
  }

  async python() {
    return await this.#environment() ?? DEFAULT_PYTHON;
  }

  async #start(program) {
    return Kernel.start(await this.#guest, { program, directory: directoryOf(this.#notebook) });
  }

  prepare() {
    if (!this.#kernel) this.#prepared ??= this.#start(DEFAULT_PYTHON).catch(() => undefined);
  }

  async #find() {
    const program = await this.#environment();
    if (program) return this.#start(program);
    const prepared = this.#prepared;
    this.#prepared = undefined;
    return await prepared ?? this.#start(DEFAULT_PYTHON);
  }

  get kernel() {
    this.#kernel ??= this.#find();
    this.#kernel.catch(() => { this.#kernel = undefined; });
    return this.#kernel;
  }

  async whenIdle() {
    const kernel = await this.#kernel;
    return kernel?.isBusy ? undefined : kernel;
  }

  async execute(controller, cell) {
    const execution = controller.createNotebookCellExecution(cell);
    execution.executionOrder = ++this.#count;
    execution.start(Date.now());
    const output = new CellOutput(execution);
    await output.clear();
    try {
      const kernel = await this.kernel;
      const done = await kernel.execute(cell.document.getText(), this.#count, (event) => (event.type === 'input' ? this.#answer(kernel, event) : output.show(event)));
      if (!done) this.#kernel = undefined;
      const error = done ? done.error : { name: 'Python stopped', message: 'the variables of the notebook are lost, the next cell starts it again' };
      if (error) await output.fail(error);
      execution.end(!error, Date.now());
      return error;
    } catch (error) {
      await output.fail(error);
      execution.end(false, Date.now());
      return error;
    }
  }

  async #answer(kernel, { prompt, password }) {
    const answer = await vscode.window.showInputBox({ prompt, password, title: 'The notebook asks', ignoreFocusOut: true });
    await kernel.send({ answer });
  }

  async interrupt() {
    (await this.#kernel)?.interrupt();
  }

  async stop(program = this.#program) {
    const started = [this.#kernel, this.#prepared];
    this.#program = program;
    this.#kernel = undefined;
    this.#prepared = undefined;
    this.#count = 0;
    for (const { value } of await Promise.allSettled(started)) value?.stop();
  }
}

export async function openNotebooksAsSuch() {
  (await getService(INotebookService)).getContributedNotebookTypes();
}

export function registerNotebooks(guest) {
  const sessions = new Map();
  const sessionOf = (notebook) => {
    if (!sessions.has(notebook)) sessions.set(notebook, new Session(guest, notebook));
    return sessions.get(notebook);
  };
  const controller = vscode.notebooks.createNotebookController('client-ide.python', TYPE, 'Python');
  controller.supportedLanguages = [LANGUAGE];
  controller.supportsExecutionOrder = true;
  controller.description = 'WebAssembly';

  const help = async (cell, error, session) => {
    if (error.missing) {
      const isInstalled = await proposeModules(await guest, [error.missing.split('.')[0]], { python: await session.python() });
      if (isInstalled) await run([cell], cell.notebook);
    } else if (needsLinux(error)) {
      const choice = await vscode.window.showWarningMessage(`${error.message.split(' ')[0].split('/').at(-1)} only exists for Linux: the notebook has to run in an emulated Python, which is slower.`, 'Restart and Run Above');
      if (!choice) return;
      await session.stop(LINUX_PYTHON);
      await run(cell.notebook.getCells().slice(0, cell.index + 1).filter(({ kind }) => kind === vscode.NotebookCellKind.Code), cell.notebook);
    }
  };
  async function run(cells, notebook) {
    const session = sessionOf(notebook);
    for (const cell of cells) {
      const error = await session.execute(controller, cell);
      if (error) return void help(cell, error, session).catch(({ message }) => vscode.window.showErrorMessage(message));
    }
  }
  controller.executeHandler = run;
  controller.interruptHandler = (notebook) => sessionOf(notebook).interrupt();

  const prefer = (notebook) => notebook.notebookType === TYPE && controller.updateNotebookAffinity(notebook, vscode.NotebookControllerAffinity.Preferred);
  vscode.workspace.notebookDocuments.forEach(prefer);
  vscode.workspace.onDidOpenNotebookDocument(prefer);
  vscode.workspace.onDidCloseNotebookDocument((notebook) => {
    sessions.get(notebook)?.stop();
    sessions.delete(notebook);
  });

  const prepare = (editor) => editor?.notebook.notebookType === TYPE && sessionOf(editor.notebook).prepare();
  prepare(vscode.window.activeNotebookEditor);
  vscode.window.onDidChangeActiveNotebookEditor(prepare);

  registerCommand({
    id: 'notebook.restart',
    category: 'Notebook',
    title: 'Restart Python',
    icon: Codicon.debugRestart,
    precondition: IS_NOTEBOOK,
    menu: { id: MenuId.NotebookToolbar, group: 'navigation/execute', order: 5, when: IS_NOTEBOOK },
  }, async () => {
    const notebook = vscode.window.activeNotebookEditor?.notebook;
    if (!notebook) return;
    await sessionOf(notebook).stop();
    sessionOf(notebook).prepare();
  });

  const cellsOfPython = { notebookType: TYPE, language: LANGUAGE };
  const kernelFor = ({ uri }) => {
    const notebook = vscode.workspace.notebookDocuments.find((opened) => opened.getCells().some(({ document }) => document.uri.toString() === uri.toString()));
    return notebook && sessionOf(notebook).whenIdle();
  };
  vscode.languages.registerCompletionItemProvider(cellsOfPython, {
    async provideCompletionItems(document, position) {
      const kernel = await kernelFor(document);
      if (!kernel) return [];
      const { names, length } = await kernel.complete(document.lineAt(position).text.slice(0, position.character));
      const range = new vscode.Range(position.translate(0, -length), position);
      return names.map((name) => Object.assign(new vscode.CompletionItem(name, vscode.CompletionItemKind.Variable), { range }));
    },
  }, '.');
  vscode.languages.registerHoverProvider(cellsOfPython, {
    async provideHover(document, position) {
      const range = document.getWordRangeAtPosition(position, NAME);
      const kernel = range && await kernelFor(document);
      if (!kernel) return undefined;
      const { signature, text } = await kernel.inspect(document.getText(range));
      return signature && new vscode.Hover([new vscode.MarkdownString().appendCodeblock(signature, LANGUAGE), new vscode.MarkdownString().appendText(text)], range);
    },
  });
}
