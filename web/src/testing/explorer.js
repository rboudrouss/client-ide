import { relative } from '@jspm/core/nodelibs/path';
import * as vscode from 'vscode';
import { PROJECT } from '../projects/current.js';
import { GO_TESTS } from './go.js';
import { JAVASCRIPT_TESTS } from './javascript.js';
import { PHP_TESTS } from './php.js';
import { PYTHON_TESTS } from './python.js';
import { RUBY_TESTS } from './ruby.js';

const MOST_FILES = 1000;
const CHANGES_DELAY = 300;

const pathOf = (uri) => relative(PROJECT, uri.path);
const IGNORED = ['node_modules', '.venv', 'vendor', 'venv', 'site-packages', '__pycache__'];
const isIgnored = (path) => path.split('/').some((name) => IGNORED.includes(name));
const inTerminal = (text) => text.replaceAll(/\r?\n/g, '\r\n');

class TestExplorer {
  #guest;
  #language;
  #controller;
  #profile;
  #cases = new Set();
  #changed = new Set();
  #timer;

  constructor(guest, language) {
    this.#guest = guest;
    this.#language = language;
  }

  async start() {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.workspace.workspaceFolders[0], this.#language.files));
    const change = (uri) => isIgnored(pathOf(uri)) || this.#change(uri);
    watcher.onDidCreate(change);
    watcher.onDidChange(change);
    watcher.onDidDelete(change);
    await this.#discoverAll();
  }

  #change(uri) {
    this.#changed.add(pathOf(uri));
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      const files = [...this.#changed];
      this.#changed.clear();
      this.#discover(files).catch((error) => console.warn(error));
    }, CHANGES_DELAY);
  }

  async #discoverAll() {
    const uris = await vscode.workspace.findFiles(this.#language.files, `**/{${IGNORED.join(',')}}/**`, MOST_FILES);
    const files = uris.map(pathOf).sort();
    this.#controller?.items.forEach(({ id }) => { if (!files.includes(id)) this.#controller.items.delete(id); });
    if (files.length) await this.#discover(files);
  }

  async #discover(files) {
    for (const { file, tests, error } of await this.#language.discover(await this.#guest, files)) {
      if (!tests && !this.#controller) continue;
      const known = this.#controller?.items.get(file);
      if (error) {
        if (await vscode.workspace.fs.stat(vscode.Uri.file(`${PROJECT}/${file}`)).then(() => true, () => false)) {
          if (known) known.error = error;
        } else this.#controller.items.delete(file);
        continue;
      }
      if (!tests.length) {
        this.#controller?.items.delete(file);
        continue;
      }
      this.#controller ??= this.#createController();
      const item = known ?? this.#controller.createTestItem(file, file, vscode.Uri.file(`${PROJECT}/${file}`));
      item.error = undefined;
      this.#fill(item, tests);
      this.#controller.items.add(item);
    }
  }

  #createController() {
    const controller = vscode.tests.createTestController(`client-ide.${this.#language.language}`, this.#language.language);
    controller.refreshHandler = () => this.#discoverAll();
    this.#profile = controller.createRunProfile('Run', vscode.TestRunProfileKind.Run, (request, token) => this.#answer(request, token), true, undefined, true);
    return controller;
  }

  #fill(parent, tests) {
    parent.children.replace(tests.map(({ id, name, lines: [first, last], children, isCase }) => {
      const item = parent.children.get(id) ?? this.#controller.createTestItem(id, name, parent.uri);
      item.range = new vscode.Range(first - 1, 0, last, 0);
      if (isCase) this.#cases.add(id);
      else this.#cases.delete(id);
      if (children.length) this.#fill(item, children);
      return item;
    }));
  }

  #itemFor(id) {
    const [file, ...path] = this.#language.pathOf(id);
    let item = this.#controller.items.get(file);
    for (const step of path) item = item && (item.children.get(step) ?? this.#add(item, step));
    return item;
  }

  #add(parent, id) {
    const item = this.#controller.createTestItem(id, id.slice(parent.id.length).replace(/^::/, ''), parent.uri);
    item.range = parent.range;
    parent.children.add(item);
    return item;
  }

  async #answer(request, token) {
    if (!request.continuous) return void await this.#run(request, token);
    const saved = vscode.workspace.onDidSaveTextDocument(({ languageId }) => {
      if ((this.#language.languages ?? [this.#language.language]).includes(languageId)) this.#run(request, token);
    });
    token.onCancellationRequested(() => saved.dispose());
  }

  #leavesOf(items, excluded = []) {
    const leaves = [];
    const visit = (item) => {
      if (excluded.includes(item)) return;
      if (!item.children.size || item.id.includes('::') && this.#isParametrized(item)) leaves.push(item);
      else item.children.forEach(visit);
    };
    items.forEach(visit);
    return leaves;
  }

  #isParametrized(item) {
    let isInstance = false;
    item.children.forEach(({ id }) => { isInstance ||= id.startsWith(`${item.id}[`); });
    return isInstance;
  }

  async #run(request, token) {
    const run = this.#controller.createTestRun(request);
    const cancellation = new AbortController();
    token.onCancellationRequested(() => cancellation.abort());
    try {
      await vscode.workspace.saveAll(false);
      const items = request.include ?? this.#controller.items;
      const leaves = this.#leavesOf(items, request.exclude);
      if (!leaves.length) return;
      leaves.forEach((item) => run.enqueued(item));
      const asked = request.exclude?.length ? leaves : [...this.#roots(items)];
      const isCase = leaves.every(({ id }) => this.#cases.has(id));
      const guest = await this.#guest;
      const start = async (installed = []) => {
        const lacking = [];
        const runner = await this.#language.run(guest, asked.map(({ id }) => ({ id, isCase })), {
          signal: cancellation.signal,
          onOutput: (text) => run.appendOutput(inTerminal(text)),
          onMessage: (message) => (message.lacks ? lacking.push(message) : this.#report(run, message)),
        });
        if (!lacking.length) return;
        const names = lacking.map(({ lacks }) => lacks);
        const isNew = names.some((name) => !installed.includes(name));
        if (isNew && await this.#language.install(guest, names, runner)) await start(names);
        else lacking.forEach(({ lacks, text = `${lacks} is not installed.\n` }) => run.appendOutput(inTerminal(text)));
      };
      await start();
    } catch (error) {
      run.appendOutput(inTerminal(`${error.message}\n`));
    } finally {
      run.end();
    }
  }

  #roots(items) {
    const roots = [];
    items.forEach((item) => roots.push(item));
    return roots;
  }

  #report(run, { started, isCase, broken, ended, outcome, seconds, text = '', when, message, line, expected, actual }) {
    if (started) {
      const item = this.#itemFor(started);
      if (isCase) this.#cases.add(started);
      if (item) run.started(item);
    } else if (broken) {
      const item = this.#itemFor(broken);
      if (item) this.#leavesOf([item]).forEach((leaf) => run.errored(leaf, new vscode.TestMessage(inTerminal(text))));
    } else if (ended) {
      const item = this.#itemFor(ended);
      if (!item) return;
      const duration = seconds * 1000;
      if (outcome === 'passed') run.passed(item, duration);
      else if (outcome === 'skipped') run.skipped(item);
      else {
        if (!text) return run.failed(item, [], duration);
        const shown = expected === undefined ? new vscode.TestMessage(inTerminal(text)) : vscode.TestMessage.diff(message, expected, actual);
        if (line) shown.location = new vscode.Location(item.uri, new vscode.Position(line - 1, 0));
        else if (item.range) shown.location = new vscode.Location(item.uri, item.range.start);
        if (when && when !== 'call') run.errored(item, shown, duration);
        else run.failed(item, shown, duration);
      }
    }
  }
}

export const startTests = (guest) => Promise.all([PYTHON_TESTS, GO_TESTS, JAVASCRIPT_TESTS, PHP_TESTS, RUBY_TESTS].map((language) => new TestExplorer(guest, language).start()));
