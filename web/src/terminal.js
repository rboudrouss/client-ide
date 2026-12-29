import { SimpleTerminalBackend, SimpleTerminalProcess } from '@codingame/monaco-vscode-terminal-service-override';
import * as vscode from 'vscode';
import { announcePorts, expectOtherServers } from './ports/ports.js';
import { PROJECT } from './projects/current.js';
import { projectEnvironment } from './projects/environment.js';

const ENTER = '\r';
const SHELL = '/bin/bash';
const SHELLS = ['bash', SHELL];
const withoutMissing = (env) => Object.fromEntries(Object.entries(env).filter(([, value]) => typeof value === 'string'));

const processes = new Map();
const started = new vscode.EventEmitter();
const submitted = new vscode.EventEmitter();
export const onDidStartProcess = started.event;
export const onDidSubmitLine = submitted.event;
export const processOf = async (terminal) => processes.get(await terminal.processId);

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
    const { executable = SHELL, args = [], cwd, env } = this.#config;
    const isPlainShell = SHELLS.includes(executable) && !args.length;
    const vm = await this.#guest;
    const process = await vm.spawn(isPlainShell ? SHELL : executable, isPlainShell ? ['-l'] : [args].flat(), {
      ...this.#size,
      cwd: (cwd?.path ?? cwd) || PROJECT,
      env: withoutMissing({ ...projectEnvironment(), TERM: 'xterm-256color', COLORTERM: 'truecolor', ...env }),
    });
    this.#process.resolve(process);
    processes.set(this.id, process);
    this.#run(process);
    started.fire(process);
    return undefined;
  }

  async #run({ output, ended }) {
    await output.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({ write: (text) => this.#show(text) }));
    const { code } = await ended;
    processes.delete(this.id);
    this.#exit.fire(code);
  }

  #show(text) {
    this.#data.fire(text);
    announcePorts(this.#guest, text);
  }

  async input(data) {
    if (data.includes(ENTER)) {
      expectOtherServers();
      submitted.fire();
    }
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
