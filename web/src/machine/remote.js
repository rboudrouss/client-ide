const FILE_OPERATIONS = ['stat', 'lstat', 'readdir', 'read', 'write', 'mkdir', 'rename', 'remove', 'chmod'];

class RemoteProcess {
  #control;

  constructor({ control, ...parts }) {
    this.#control = control;
    Object.assign(this, parts);
    this.ended = new Promise((resolve, reject) => {
      control.onmessage = ({ data: { error, result } }) => (error ? reject(Object.assign(new Error(error.message), error)) : resolve(result));
    });
    this.ended.catch(() => {});
  }

  #tell = (method, ...args) => this.#control.postMessage({ method, args });

  write = (data) => this.#tell('write', data);
  resize = (columns, rows) => this.#tell('resize', columns, rows);
  kill = (signal) => this.#tell('kill', signal);
  close = () => this.#tell('close');
}

export class RemoteMachine {
  #port;
  #waiting = new Map();
  #listeners = new Map();
  #watched = new Map();
  #next = 1;

  static async connect(port) {
    const machine = new RemoteMachine(port);
    return Object.assign(machine, await machine.#call('open'));
  }

  constructor(port) {
    this.#port = port;
    port.onmessage = ({ data: { id, error, result, event, detail } }) => {
      if (event) {
        this.#listeners.get(event)?.forEach((listener) => listener(detail));
        return;
      }
      const { resolve, reject } = this.#waiting.get(id);
      this.#waiting.delete(id);
      if (error) reject(Object.assign(new Error(error.message), error));
      else resolve(result);
    };
    this.on('watched', ({ id, event }) => this.#watched.get(id)?.(event));
    this.files = Object.fromEntries(FILE_OPERATIONS.map((operation) => [operation, (...args) => this.#call(operation, args)]));
    this.files.watch = (path, listener) => this.#watch(path, listener);
  }

  #call(method, args = [], transfer = []) {
    const id = this.#next++;
    const answered = new Promise((resolve, reject) => { this.#waiting.set(id, { resolve, reject }); });
    this.#port.postMessage({ id, method, args }, transfer);
    return answered;
  }

  async #watch(path, listener) {
    const id = this.#next++;
    this.#watched.set(id, listener);
    await this.#call('watch', [id, path]);
    return () => {
      this.#watched.delete(id);
      this.#call('unwatch', [id]);
    };
  }

  on(event, listener) {
    this.#listeners.set(event, [...this.#listeners.get(event) ?? [], listener]);
  }

  ready = () => this.#call('ready');
  exec = (file, args, options) => this.#call('exec', [file, args, options]);
  spawn = async (file, args, options) => new RemoteProcess(await this.#call('spawn', [file, args, options]));
  connect = (port) => this.#call('connect', [port]);
  prepareFor = (path) => this.#call('prepareFor', [path]);
  deleteProject = (name) => this.#call('deleteProject', [name]);
  projectFiles = (excluded = []) => this.#call('projectFiles', [excluded]);
  buffers = {
    open: async ({ id, size }) => {
      await this.#call('openBuffer', [{ id, size }]);
      return id;
    },
    read: (id, spans) => this.#call('readBuffer', [id, spans]),
    close: (id) => this.#call('closeBuffer', [id]),
  };

  picture = ({ resource, width, height, format, flags, offset }) => this.#call('picture', [{ resource, width, height, format, flags, offset }]);

  serveNode = (port) => this.#call('serveNode', [port], [port]);
}
