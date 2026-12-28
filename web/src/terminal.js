import { SimpleTerminalBackend, SimpleTerminalProcess } from '@codingame/monaco-vscode-terminal-service-override';
import * as vscode from 'vscode';
import { ENVIRONMENT } from './environment.js';
import { announcePorts } from './ports/ports.js';
import { PROJECT } from './projects/current.js';

const SHELL = '/bin/bash';
const withoutMissing = (env) => Object.fromEntries(Object.entries(env).filter(([, value]) => typeof value === 'string'));

class GuestProcess extends SimpleTerminalProcess {
  #guest;
  #config;
  #size;
  #process = Promise.withResolvers();
  #data;
  #exit = new vscode.EventEmitter();
  onProcessExit = this.#exit.event;

  constructor(id, guest, config, size, data) {
    super(id, id, PROJECT, data.event);
    this.#guest = guest;
    this.#config = config;
    this.#size = size;
    this.#data = data;
  }

  async start() {
    const { executable = SHELL, args = ['-l'], cwd, env } = this.#config;
    const vm = await this.#guest;
    const process = await vm.spawn(executable, [args].flat(), {
      ...this.#size,
      cwd: (cwd?.path ?? cwd) || PROJECT,
      env: withoutMissing({ ...ENVIRONMENT, TERM: 'xterm-256color', COLORTERM: 'truecolor', ...env }),
    });
    this.#process.resolve(process);
    this.#run(process);
    return undefined;
  }

  async #run({ output, ended }) {
    await output.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({ write: (text) => this.#show(text) }));
    const { code } = await ended;
    this.#exit.fire(code);
  }

  #show(text) {
    this.#data.fire(text);
    announcePorts(this.#guest, text);
  }

  async input(data) {
    (await this.#process.promise).write(data);
  }

  async resize(cols, rows) {
    this.#size = { cols, rows };
    (await this.#process.promise).resize(cols, rows);
  }

  async shutdown() {
    (await this.#process.promise).close();
  }

  async sendSignal(signal) {
    (await this.#process.promise).kill(signal);
  }

  refreshProperty = async (property) => (property === 'cwd' ? this.cwd : undefined);

  clearBuffer() {}
}

export class GuestTerminals extends SimpleTerminalBackend {
  #guest;
  #count = 0;

  constructor(guest) {
    super();
    this.#guest = guest;
  }

  getDefaultSystemShell = async () => SHELL;

  createProcess = async (config, cwd, cols, rows) =>
    new GuestProcess(++this.#count, this.#guest, { cwd, ...config }, { cols, rows }, new vscode.EventEmitter());
}
