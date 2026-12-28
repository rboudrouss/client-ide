import { hostSession } from './session.js';

class Live {
  #session;
  #listeners = new Set();
  room;
  link;

  #changed = () => this.#listeners.forEach((listener) => listener());
  onChange = (listener) => {
    this.#listeners.add(listener);
    return { dispose: () => this.#listeners.delete(listener) };
  };

  enter(room) {
    this.room = room;
    room.onPeople = this.#changed;
    this.#changed();
  }

  leave() {
    this.room?.dispose();
    this.room = undefined;
    this.link = undefined;
    this.#changed();
  }

  async start(room, project, rights) {
    this.enter(room);
    try {
      this.#session = await hostSession({ project, rights, onGuest: (port) => room.add(port), onEnded: () => this.leave() });
      this.link = this.#session.link;
      this.#changed();
    } catch (error) {
      this.leave();
      throw error;
    }
  }

  end = () => this.#session.end();
}

export const live = new Live();
