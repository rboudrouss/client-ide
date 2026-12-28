import { prepareFor } from './programs.js';
import { Screen } from './screen.js';

const FILE_OPERATIONS = new Set(['stat', 'lstat', 'readdir', 'read', 'write', 'mkdir', 'unlink', 'rmdir', 'rename', 'readlink', 'symlink', 'chmod', 'realpath', 'access', 'utimes', 'truncate']);
const NOTHING = { result: undefined };

const describe = ({ name, message, code, syscall, path }) => ({ name, message, code, syscall, path });

export class PageService {
  #port;
  #machine;
  #files;
  #node;
  #project;
  #deleteProject;
  #ready;
  #canWrite;
  #screen;
  #onTerminal;
  #processes = new Set();
  #watched = new Map();
  #listener = {
    onChanges: (changes) => this.announce('changes', changes),
    onFailure: (error) => this.announce('projectNotSaved', error?.message),
  };

  constructor({ port, name, machine, files, node, project, deleteProject, canWrite, isFar, onTerminal, ready = machine }) {
    this.#port = port;
    this.#machine = machine;
    this.#files = files;
    this.#node = node;
    this.name = name;
    this.#project = project;
    this.#deleteProject = deleteProject;
    this.#ready = ready;
    this.#canWrite = canWrite;
    this.#onTerminal = onTerminal;
    if (canWrite) this.#screen = this.#openScreen(isFar);
    port.onmessage = ({ data: { id, method, args } }) => this.#serve(id, method, args);
  }

  announce(event, detail, transfer = []) {
    this.#port.postMessage({ event, detail }, transfer);
  }

  async #openScreen(isFar) {
    const onConnection = ({ readable, writable }) => this.announce('screen', { readable, writable }, [readable, writable]);
    return new Screen(await this.#machine, { isFar, onConnection });
  }

  async #serve(id, method, args) {
    try {
      const { result, transfer = [] } = await this.#answer(method, args);
      this.#port.postMessage({ id, result }, transfer);
    } catch (error) {
      this.#port.postMessage({ id, error: describe(error) });
    }
  }

  #answer = async (method, args) => (FILE_OPERATIONS.has(method) ? { result: await this.#files[method](...args) } : this[`$${method}`](...args));

  async $open() {
    const { root } = await this.#project;
    return { result: { root, canWrite: this.#canWrite, isNew: (await this.#project).attach(this.#listener) } };
  }

  async $ready() {
    await Promise.all([this.#ready, (await this.#project).mounted]);
    return NOTHING;
  }

  async $exec(file, args, options) {
    return { result: await (await this.#machine).exec(file, args, options) };
  }

  async $spawn(file, args, options = {}) {
    const env = { ...(await this.#screen)?.environment, ...options.env };
    const process = await (await this.#machine).spawn(file, args, { ...options, env });
    if (options.pty !== false) this.#onTerminal(this);
    this.#processes.add(process);
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data: { method, args: rest } }) => process[method](...rest);
    process.ended.then((result) => port1.postMessage({ result }), (error) => port1.postMessage({ error: describe(error) })).then(() => this.#processes.delete(process));
    const { pid, output, stdin, stdout, stderr } = process;
    const streams = options.pty === false ? { stdin, stdout, stderr } : { output };
    return { result: { pid, control: port2, ...streams }, transfer: [port2, ...Object.values(streams)] };
  }

  async $prepareFor(path) {
    if (this.#canWrite) prepareFor([path]);
    return NOTHING;
  }

  async $connect(port) {
    const { readable, writable } = await (await this.#machine).connect(port);
    return { result: { readable, writable }, transfer: [readable, writable] };
  }

  async $openBuffer(handle) {
    await (await this.#screen).open(handle);
    return NOTHING;
  }

  async $readBuffer(id, spans) {
    const result = await (await this.#screen).read(id, spans);
    return { result, transfer: result.map(({ buffer }) => buffer) };
  }

  async $closeBuffer(id) {
    (await this.#screen).close(id);
    return NOTHING;
  }

  async $picture(reference) {
    const result = await (await this.#screen).picture(reference);
    return { result, transfer: result instanceof ImageBitmap ? [result] : [] };
  }

  async $watch(id, path) {
    this.#watched.set(id, await this.#files.watch(path, (event) => this.announce('watched', { id, event })));
    return NOTHING;
  }

  async $unwatch(id) {
    this.#watched.get(id)?.();
    this.#watched.delete(id);
    return NOTHING;
  }

  async $remove(path) {
    if (!this.#canWrite) await this.#files.unlink(path);
    const { type } = await this.#files.lstat(path);
    if (type !== 'dir') return { result: await this.#files.unlink(path) };
    const project = await this.#project;
    if (project.contains(path)) project.empty(path);
    else for (const { name } of await this.#files.readdir(path)) await this.$remove(`${path}/${name}`);
    return { result: await this.#files.rmdir(path) };
  }

  async $projectFiles(excluded) {
    return { result: (await this.#project).files(excluded) };
  }

  async $deleteProject(name) {
    if (!this.#deleteProject) throw new Error('Only the owner of the project deletes it.');
    await this.#deleteProject(name, this);
    return NOTHING;
  }

  async $serveNode(port) {
    this.#node.adopt(port);
    return NOTHING;
  }

  async close() {
    (await this.#project).detach(this.#listener);
    this.#watched.forEach((stop) => stop());
    this.#processes.forEach((process) => process.close());
    await (await this.#screen)?.stop();
  }
}
