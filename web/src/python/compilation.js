import * as vscode from 'vscode';
import { runInTerminal } from '../run/terminal.js';

const COMMAND = /(?<=")compile-extensions [\w.-]+(?=" makes it native)/;

export const linkCompilation = (guest) => vscode.window.registerTerminalLinkProvider({
  provideTerminalLinks({ line }) {
    const [command] = COMMAND.exec(line) ?? [];
    return command ? [{ startIndex: line.indexOf(command), length: command.length, tooltip: 'Compile it to WebAssembly', command }] : [];
  },
  handleTerminalLink: async ({ command }) => runInTerminal(await guest, command),
});
