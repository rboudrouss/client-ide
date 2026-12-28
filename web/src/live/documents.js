import { editor } from 'monaco-editor';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';
import { PROJECT } from '../projects/current.js';
import { Binding } from './binding.js';

const isShared = ({ uri }) => uri.scheme === 'file' && uri.path.startsWith(`${PROJECT}/`);

export class SharedDocuments {
  #send;
  #documents = new Map();
  #bindings = new Map();
  #wanted;
  #stops;

  constructor(send, onOpened) {
    this.#send = send;
    this.#wanted = onOpened;
    this.#stops = [
      editor.onDidCreateModel((model) => this.#opened(model)),
      editor.onWillDisposeModel(({ uri }) => this.#unbind(uri.path)),
    ];
    editor.getModels().forEach((model) => this.#opened(model));
  }

  has = (path) => this.#documents.has(path);
  stateOf = (path) => encodeStateAsUpdate(this.#documents.get(path));

  #opened(model) {
    if (!isShared(model)) return;
    if (this.has(model.uri.path)) this.#bind(model);
    else this.#wanted?.(model.uri.path);
  }

  #bind(model) {
    const { path } = model.uri;
    this.#unbind(path);
    this.#bindings.set(path, new Binding(this.#documents.get(path), model));
  }

  #unbind(path) {
    this.#bindings.get(path)?.dispose();
    this.#bindings.delete(path);
  }

  #add(path, document) {
    document.on('update', (update, origin) => this.#send(path, update, origin));
    this.#documents.set(path, document);
    const model = editor.getModels().find(({ uri }) => uri.scheme === 'file' && uri.path === path);
    if (model) this.#bind(model);
  }

  create(path, content) {
    const document = new Doc();
    const model = editor.getModels().find(({ uri }) => uri.scheme === 'file' && uri.path === path);
    document.getText().insert(0, model?.getValue() ?? content);
    this.#add(path, document);
  }

  receive(path, update, origin) {
    const document = this.#documents.get(path) ?? new Doc();
    applyUpdate(document, update, origin);
    if (!this.has(path)) this.#add(path, document);
  }

  dispose() {
    this.#stops.forEach((stop) => stop.dispose());
    this.#bindings.forEach((binding) => binding.dispose());
    this.#documents.forEach((document) => document.destroy());
  }
}
