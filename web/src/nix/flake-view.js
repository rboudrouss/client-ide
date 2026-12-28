import * as vscode from 'vscode';
import { PROJECT } from '../projects/current.js';
import { fingerprint } from './fingerprint.js';

const SYSTEM = 'aarch64-linux';
const KINDS = {
  apps: ['Applications', 'program', 'run'],
  packages: ['Packages', 'program', 'package'],
  devShells: ['Development Shells', 'shell', 'terminal'],
  checks: ['Checks', 'check', 'checklist'],
  formatter: ['Formatter', 'formatter', 'list-flat'],
  templates: ['Templates', 'template', 'file-code'],
};
const { Collapsed, Expanded, None } = vscode.TreeItemCollapsibleState;

const item = (label, properties, children) => Object.assign(new vscode.TreeItem(label, children ? Expanded : None), { children, ...properties });
const icon = (name) => new vscode.ThemeIcon(name);
const nodesIn = (lock, { inputs = {} }) => Object.entries(inputs).filter(([, node]) => typeof node === 'string').map(([name, node]) => [name, lock.nodes[node]]);

function describeInput([name, { locked: { rev, lastModified, narHash }, original }]) {
  const reference = original.type === 'indirect' ? original.id : [original.owner ?? original.url ?? original.path, original.repo, original.ref].filter(Boolean).join('/');
  const date = lastModified && new Date(lastModified * 1000).toLocaleDateString();
  return item(name, { contextValue: 'input', input: name, iconPath: icon('git-commit'), description: [reference, date].filter(Boolean).join(' · '), tooltip: `${name} at ${rev ?? narHash}` });
}

function describeOutputs(outputs) {
  return Object.entries(KINDS).flatMap(([kind, [label, contextValue, iconName]]) => {
    const all = kind === 'templates' ? outputs[kind] : outputs[kind]?.[SYSTEM];
    const entries = Object.entries((kind === 'formatter' && all?.type ? { formatter: all } : all) ?? {});
    if (!entries.length) return [];
    return [item(label, {}, entries.map(([output, { name, description }]) => item(output, { contextValue, output, iconPath: icon(iconName), description: description || name })))];
  });
}

export class FlakeView {
  #files;
  #log;
  #outputs;
  #known;
  #change = new vscode.EventEmitter();
  onDidChangeTreeData = this.#change.event;

  constructor(machine, log) {
    this.#files = machine.files;
    this.#log = () => log.run(machine, ['nix', 'flake', 'show', '--json']);
    this.view = vscode.window.createTreeView('client-ide.flake', { treeDataProvider: this });
  }

  refresh = () => this.#change.fire();

  getTreeItem = (element) => element;

  async getChildren(element) {
    if (element) return element.children ?? this.#readOutputs();
    return [...await this.#inputs(), Object.assign(new vscode.TreeItem('Outputs', this.#outputs ? Expanded : Collapsed), { id: 'outputs' })];
  }

  async #inputs() {
    const content = await this.#files.read(`${PROJECT}/flake.lock`).catch(() => undefined);
    if (!content) return [];
    const lock = JSON.parse(new TextDecoder().decode(content));
    const inputs = nodesIn(lock, lock.nodes[lock.root]).map(describeInput);
    return inputs.length ? [item('Inputs', { id: 'inputs' }, inputs)] : [];
  }

  async #readOutputs() {
    const current = await fingerprint(this.#files);
    if (this.#known !== current) {
      try {
        this.#outputs = describeOutputs(JSON.parse(await this.#log()));
        this.#known = await fingerprint(this.#files);
      } catch (error) {
        return [item(error.message, { iconPath: icon('error'), command: { command: 'client-ide.nix.showLog', title: 'Show Log' } })];
      }
    }
    return this.#outputs.length ? this.#outputs : [item(`Nothing for ${SYSTEM}`, { iconPath: icon('info') })];
  }
}
