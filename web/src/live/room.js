import { getService, IFilesConfigurationService } from '@codingame/monaco-vscode-api';
import * as vscode from 'vscode';
import { PROJECT } from '../projects/current.js';
import { Cursors } from './cursors.js';
import { SharedDocuments } from './documents.js';

const NAME = 'client-ide.name';
const COLORS = ['#c4314b', '#0b6bcb', '#8250df', '#1a7f37', '#b35900', '#0e7490', '#bf3989', '#6b7280'];
const HOST = 0;
const isInProject = (path) => typeof path === 'string' && path.startsWith(`${PROJECT}/`) && !path.split('/').includes('..');

export const ownName = () => localStorage.getItem(NAME) ?? '';
export const rememberName = (name) => localStorage.setItem(NAME, name);

const placeOf = ({ document, selection: { start, end } }) => ({ path: document.uri.path, start: [start.line, start.character], end: [end.line, end.character] });

class Room {
  #cursors = new Cursors();
  #stop;
  #saving;
  people = [];
  onPeople = () => {};

  constructor() {
    this.#stop = vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => this.sendCursor(placeOf(textEditor)));
    this.#saving = getService(IFilesConfigurationService);
    this.#saving.then((service) => { service.preventSaveConflicts = () => false; });
  }

  setPeople(people) {
    this.people = people;
    this.#cursors.setPeople(people.filter(({ id }) => id !== this.id));
    this.onPeople();
  }

  moveCursor = (id, place) => id !== this.id && isInProject(place.path) && this.#cursors.move(id, place);

  async follow(id) {
    const place = this.#cursors.placeOf(id);
    if (!place) return;
    const start = new vscode.Position(...place.start);
    await vscode.window.showTextDocument(vscode.Uri.file(place.path), { selection: new vscode.Range(start, start) });
  }

  dispose() {
    this.#saving.then((service) => { delete service.preventSaveConflicts; });
    this.#stop.dispose();
    this.#cursors.dispose();
    this.documents.dispose();
  }
}

export class HostedRoom extends Room {
  id = HOST;
  #vm;
  #canWrite;
  #guests = new Map();
  #next = 1;

  constructor(vm, canWrite) {
    super();
    this.#vm = vm;
    this.#canWrite = canWrite;
    this.documents = new SharedDocuments((path, update, origin) => this.#broadcast({ path, update }, origin));
    this.setPeople([{ id: HOST, name: ownName() || 'Host', color: COLORS[HOST] }]);
  }

  sendCursor = (place) => this.#broadcast({ cursor: place, id: HOST });

  #broadcast(message, except) {
    this.#guests.forEach((port) => port !== except && port.postMessage(message));
  }

  #update(people) {
    this.setPeople(people);
    this.#broadcast({ people });
  }

  add(port) {
    const id = this.#next++;
    this.#guests.set(id, port);
    port.onmessage = ({ data }) => this.#receive(id, port, data).catch(console.warn);
    return () => {
      this.#guests.delete(id);
      this.#update(this.people.filter((person) => person.id !== id));
    };
  }

  async #receive(id, port, { name, wanted, path, update, cursor }) {
    if (name !== undefined) {
      const person = { id, name: String(name).slice(0, 40) || `Guest ${id}`, color: COLORS[id % COLORS.length] };
      port.postMessage({ you: id });
      this.#update([...this.people, person]);
      vscode.window.showInformationMessage(`${person.name} joined the live session.`);
    } else if (isInProject(wanted)) {
      if (!this.documents.has(wanted)) {
        const content = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await this.#vm.files.read(wanted));
        if (!this.documents.has(wanted)) this.documents.create(wanted, content);
      }
      port.postMessage({ path: wanted, update: this.documents.stateOf(wanted) });
    } else if (update && this.#canWrite && this.documents.has(path)) this.documents.receive(path, update, port);
    else if (cursor) {
      this.moveCursor(id, cursor);
      this.#broadcast({ cursor, id }, port);
    }
  }
}

export class JoinedRoom extends Room {
  #port;

  constructor(port) {
    super();
    this.#port = port;
    port.onmessage = ({ data: { you, people, path, update, cursor, id } }) => {
      if (you !== undefined) this.id = you;
      else if (people) this.setPeople(people);
      else if (update) this.documents.receive(path, update, port);
      else if (cursor) this.moveCursor(id, cursor);
    };
    port.postMessage({ name: ownName() });
    this.documents = new SharedDocuments((path, update, origin) => origin !== port && port.postMessage({ path, update }), (wanted) => port.postMessage({ wanted }));
  }

  sendCursor = (place) => this.#port.postMessage({ cursor: place });
}
