import * as vscode from 'vscode';

const STREAMS = { stdout: vscode.NotebookCellOutputItem.stdout, stderr: vscode.NotebookCellOutputItem.stderr };

const itemOf = ([type, content]) => (typeof content === 'string'
  ? vscode.NotebookCellOutputItem.text(content, type)
  : new vscode.NotebookCellOutputItem(Uint8Array.fromBase64(content.base64), type));

export class CellOutput {
  #execution;
  #stream;
  #name;
  #isToClear = false;

  constructor(execution) {
    this.#execution = execution;
  }

  async clear() {
    this.#stream = undefined;
    this.#isToClear = false;
    await this.#execution.clearOutput();
  }

  async #append(output) {
    if (this.#isToClear) await this.clear();
    this.#stream = undefined;
    await this.#execution.appendOutput(output);
  }

  async show({ type, name, text, data, wait }) {
    if (type === 'clear') {
      if (wait) this.#isToClear = true;
      else await this.clear();
    } else if (type === 'stream') {
      if (this.#stream && this.#name === name && !this.#isToClear) return this.#execution.appendOutputItems(STREAMS[name](text), this.#stream);
      const output = new vscode.NotebookCellOutput([STREAMS[name](text)]);
      await this.#append(output);
      this.#stream = output;
      this.#name = name;
    } else await this.#append(new vscode.NotebookCellOutput(Object.entries(data).map(itemOf)));
    return undefined;
  }

  fail = ({ name = 'Error', message, stack }) => this.#append(new vscode.NotebookCellOutput([vscode.NotebookCellOutputItem.error({ name, message, stack })]));
}
