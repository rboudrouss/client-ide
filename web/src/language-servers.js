import { AbstractMessageReader, AbstractMessageWriter, BaseLanguageClient, RevealOutputChannelOn } from 'vscode-languageclient/browser';
import * as vscode from 'vscode';
import { PROJECT } from './projects/current.js';
import { projectEnvironment } from './projects/environment.js';
import { startPythonServer } from './python/server.js';
import { GUEST_SERVERS } from './servers.js';

const SEPARATOR = '\r\n\r\n';

function concatenate(first, second) {
  const joined = new Uint8Array(first.length + second.length);
  joined.set(first);
  joined.set(second, first.length);
  return joined;
}

class StreamReader extends AbstractMessageReader {
  #stream;

  constructor(stream) {
    super();
    this.#stream = stream;
  }

  listen(callback) {
    this.#read(callback).catch((error) => this.fireError(error)).finally(() => this.fireClose());
    return { dispose() {} };
  }

  async #read(callback) {
    const decoder = new TextDecoder();
    let received = new Uint8Array();
    for await (const chunk of this.#stream) {
      received = concatenate(received, chunk);
      for (;;) {
        const header = decoder.decode(received.subarray(0, 200));
        const end = header.indexOf(SEPARATOR);
        if (end < 0) break;
        const start = end + SEPARATOR.length;
        const size = Number(/Content-Length: (\d+)/i.exec(header)[1]);
        if (received.length < start + size) break;
        callback(JSON.parse(decoder.decode(received.subarray(start, start + size))));
        received = received.subarray(start + size);
      }
    }
  }
}

class StreamWriter extends AbstractMessageWriter {
  #writer;

  constructor(stream) {
    super();
    this.#writer = stream.getWriter();
  }

  async write(message) {
    const encoder = new TextEncoder();
    const body = encoder.encode(JSON.stringify(message));
    await this.#writer.write(concatenate(encoder.encode(`Content-Length: ${body.length}${SEPARATOR}`), body));
  }

  end() {
    this.#writer.close();
  }
}

class GuestLanguageClient extends BaseLanguageClient {
  #guest;
  #server;

  constructor(guest, server) {
    super(server.name, server.name, {
      documentSelector: server.languages.map((language) => ({ scheme: 'file', language })),
      revealOutputChannelOn: RevealOutputChannelOn.Never,
    });
    this.#guest = guest;
    this.#server = server;
  }

  async createMessageTransports() {
    const { command, args = [], env = () => ({}) } = this.#server;
    const environment = projectEnvironment();
    const vm = await this.#guest;
    const { stdin, stdout, stderr } = await vm.spawn(command, args, { pty: false, cwd: PROJECT, env: { ...environment, ...env(environment) } });
    stderr.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({ write: (text) => this.outputChannel.append(text) }));
    return { reader: new StreamReader(stdout), writer: new StreamWriter(stdin) };
  }
}

const running = new Set();

async function start(client) {
  running.add(client);
  await client.start();
}

export const restartLanguageServers = () => Promise.all([...running].map((client) => client.restart()));

export function startLanguageServers(guest, files, prepareFor) {
  const waiting = new Set([
    { languages: ['python'], start: () => startPythonServer(files, vscode.Uri.file(PROJECT), guest) },
    ...GUEST_SERVERS.map((server) => ({ languages: server.languages, start: () => start(new GuestLanguageClient(guest, server)) })),
  ]);
  const startFor = ({ languageId, uri }) => {
    if (uri.scheme === 'file') prepareFor(uri.path);
    const server = [...waiting].find(({ languages }) => languages.includes(languageId));
    if (!server) return;
    waiting.delete(server);
    server.start();
  };
  vscode.workspace.onDidOpenTextDocument(startFor);
  vscode.workspace.textDocuments.forEach(startFor);
}
