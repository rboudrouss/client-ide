import { createStreamLink, createWland } from 'wland/client';
import { detectLayout, layoutKeymap } from 'wland/keymaps';
import wasm from 'wland/wland.wasm?url';
import { ScreenTab } from './tab.js';
import { WindowFrame } from './frame.js';
import styles from './screen.css?inline';

const DEFAULT_LAYOUT = 'us';
const GONE = 400;

const imageOf = (picture) => (picture instanceof Uint8Array ? createImageBitmap(new Blob([picture])) : picture);
const spanOf = ({ offset, dst }) => ({ offset, length: dst.length });

export class Desktop {
  #wland;
  #tab;
  #frames = new Map();
  #container = Object.assign(document.createElement('div'), { className: 'screen-desktop' });
  #waiting;
  #sizes = new ResizeObserver(() => this.#arrange());

  static async start(machine, links) {
    document.head.append(Object.assign(document.createElement('style'), { textContent: styles }));
    const desktop = new Desktop();
    await desktop.#run(machine, links);
    return desktop;
  }

  async #run(machine, links) {
    const container = this.#container;
    for (const type of ['keydown', 'keyup', 'keypress']) container.addEventListener(type, (event) => event.stopPropagation());
    this.#tab = new ScreenTab({ onClose: () => this.#closeAll(), onFocus: () => this.#focus() });
    this.#tab.view.append(container);
    this.#sizes.observe(this.#tab.view);
    const layout = await detectLayout().catch(() => null) ?? DEFAULT_LAYOUT;
    this.#wland = await createWland({
      container,
      wasm,
      link: createStreamLink(links),
      keymap: layoutKeymap(layout),
      decorations: 'server',
      buffers: {
        open: machine.buffers.open,
        close: machine.buffers.close,
        read: (id, offset, dst) => this.#read(machine, id, [{ offset, dst }]),
        readv: (id, reads) => this.#read(machine, id, reads),
      },
      gpu: { resolve: async (reference) => imageOf(await machine.picture(reference)), release: (image) => image.close?.() },
      interactive: (event, press) => event.type !== 'resize' && this.#move(event, press),
      onWindowsChange: () => { this.#waiting ??= setTimeout(() => this.#arrange()); },
      onEvent: ({ type, detail }) => type === 'error' && console.warn(`Screen: ${detail}`),
    });
  }

  async #read(machine, id, reads) {
    const contents = await machine.buffers.read(id, reads.map(spanOf));
    reads.forEach(({ dst }, index) => dst.set(contents[index]));
  }

  get #zoom() {
    return Number(this.#container.style.zoom) || 1;
  }

  #move({ conn, surface }, press) {
    const frame = this.#frames.get(this.#wland.view.window(conn, surface)?.key);
    frame?.move(press, this.#zoom);
    return Boolean(frame);
  }

  #arrange() {
    clearTimeout(this.#waiting);
    this.#waiting = undefined;
    if (!this.#wland) return;
    const windows = this.#wland.view.windows();
    const current = new Map(windows.map((window) => [window.key, window]));
    for (const [key, frame] of this.#frames) {
      if (current.has(key)) {
        frame.window = current.get(key);
        continue;
      }
      this.#sizes.unobserve(frame.element);
      this.#frames.delete(key);
    }
    const added = windows.filter(({ key }) => !this.#frames.has(key));
    if (!windows.length) {
      setTimeout(() => this.#frames.size || this.#tab.close(), GONE);
      return;
    }
    for (const window of added) this.#add(window);
    this.#tab.name = [...this.#frames.values()].at(-1).title;
    this.#fit();
    if (added.length) this.show();
  }

  #add(window) {
    const frame = new WindowFrame(this.#wland, window, () => this.#zoom);
    const isAlone = !this.#frames.size;
    this.#frames.set(window.key, frame);
    this.#sizes.observe(window.element);
    if (isAlone && frame.isResizable) this.#wland.wm.setMaximized(window.conn, window.surface, true);
  }

  #fit() {
    const { clientWidth: width, clientHeight: height } = this.#tab.view;
    if (!width || !height) return;
    const frames = [...this.#frames.values()];
    const zoom = Math.min(1, ...frames.filter(({ isResizable }) => !isResizable).flatMap(({ outer }) => [width / outer.width, height / outer.height]));
    Object.assign(this.#container.style, { zoom, width: `${width / zoom}px`, height: `${height / zoom}px` });
    for (const frame of frames) frame.update({ width: width / zoom, height: height / zoom });
  }

  #focus() {
    const windows = this.#wland.windows();
    (windows.find(({ focused }) => focused) ?? windows.at(-1))?.raise();
  }

  #closeAll() {
    for (const window of this.#wland.windows()) window.close();
  }

  show() {
    return this.#tab.open();
  }
}
