import { AbstractMessageReader, AbstractMessageWriter, BaseLanguageClient } from 'vscode-languageclient/browser';
import { PROJECT } from './guest.js';

const COMMAND = '/usr/bin/clangd';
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
  #vm;

  constructor(vm) {
    super('clangd', 'clangd', { documentSelector: [{ scheme: 'file', language: 'c' }, { scheme: 'file', language: 'cpp' }] });
    this.#vm = vm;
  }

  async createMessageTransports() {
    const server = await this.#vm.spawn(COMMAND, ['--log=error', '--background-index=false', '-j=2'], { pty: false, cwd: PROJECT });
    server.stderr.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({ write: (text) => this.outputChannel.append(text) }));
    return { reader: new StreamReader(server.stdout), writer: new StreamWriter(server.stdin) };
  }
}

export const startClangd = (vm) => new GuestLanguageClient(vm).start();
