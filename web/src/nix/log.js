import * as vscode from 'vscode';
import { ENVIRONMENT } from '../environment.js';
import { PROJECT } from '../projects/current.js';

const FETCHED = /^these (\d+) paths will be fetched/;
const COPIED = /^copying path '\/nix\/store\/[^-]+-([^']+)'/;
const ERROR = /^\s*error: (.+)/;

export class NixLog {
  #opened;

  get #channel() {
    return (this.#opened ??= vscode.window.createOutputChannel('Nix'));
  }

  show = async () => this.#channel.show();

  async run(machine, [command, ...args], { progress, token, env } = {}) {
    this.#channel.appendLine(`> ${args[0] === '-c' ? 'nix print-dev-env' : [command, ...args].join(' ')}`);
    const { stdout, stderr, ended, close } = await machine.spawn(command, args, { pty: false, cwd: PROJECT, env: { ...ENVIRONMENT, ...env } });
    token?.onCancellationRequested(close);
    let failure;
    let last = '';
    let total = 0;
    let count = 0;
    const describe = (line) => {
      total = Number(FETCHED.exec(line)?.[1] ?? total);
      const copied = COPIED.exec(line)?.[1];
      return copied ? `${copied} (${++count}/${Math.max(count, total)})` : line;
    };
    const report = async () => {
      let rest = '';
      for await (const text of stderr.pipeThrough(new TextDecoderStream())) {
        this.#channel.append(text);
        const lines = (rest + text).split('\n');
        rest = lines.pop();
        for (const line of lines.map((each) => each.trim()).filter(Boolean)) {
          failure = ERROR.exec(line)?.[1] ?? failure;
          last = line;
          progress?.report({ message: describe(line) });
        }
      }
    };
    const [output] = await Promise.all([new Response(stdout).text(), report()]);
    const { code } = await ended;
    if (token?.isCancellationRequested) throw new vscode.CancellationError();
    if (code) throw new Error(failure ?? last);
    return output;
  }
}
