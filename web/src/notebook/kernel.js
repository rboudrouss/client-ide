import source from './kernel.py?raw';
import { projectEnvironment } from '../projects/environment.js';

export class Kernel {
  #process;
  #writer;
  #lines;
  #turn = Promise.resolve();
  isBusy = false;

  static async start(vm, { program, directory }) {
    const process = await vm.spawn(program, ['-P', '-u', '-c', source], { pty: false, cwd: directory, env: projectEnvironment() });
    const kernel = new Kernel(process);
    const { value } = await kernel.#lines.next();
    if (!value) throw new Error(`Python did not start: ${await kernel.errors}`);
    return kernel;
  }

  constructor(process) {
    this.#process = process;
    this.#writer = process.stdin.getWriter();
    this.#lines = this.#read(process.stdout);
    this.errors = new Response(process.stderr).text();
    this.ended = process.ended;
  }

  async* #read(stdout) {
    let rest = '';
    for await (const text of stdout.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + text).split('\n');
      rest = lines.pop();
      for (const line of lines) yield JSON.parse(line);
    }
  }

  send = (request) => this.#writer.write(new TextEncoder().encode(`${JSON.stringify(request)}\n`));

  async #ask(request, last, onEvent = () => {}) {
    const previous = this.#turn;
    const { promise, resolve } = Promise.withResolvers();
    this.#turn = promise;
    await previous;
    try {
      await this.send(request);
      for (;;) {
        const { value: event, done } = await this.#lines.next();
        if (done) return undefined;
        if (event.type === last) return event;
        await onEvent(event);
      }
    } finally {
      resolve();
    }
  }

  async execute(cell, count, onEvent) {
    this.isBusy = true;
    const done = await this.#ask({ execute: cell, count }, 'done', onEvent);
    this.isBusy = false;
    return done;
  }

  complete = (text) => this.#ask({ complete: text }, 'completions');
  inspect = (name) => this.#ask({ inspect: name }, 'inspected');
  interrupt = () => this.#process.kill('SIGINT');
  stop = () => this.#process.close?.() ?? this.#process.kill('SIGKILL');
}
