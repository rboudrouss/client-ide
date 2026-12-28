const TITLE_HEIGHT = 28;
const SMALLEST = 80;

const element = (tag, properties, ...children) => {
  const created = Object.assign(document.createElement(tag), properties);
  created.append(...children);
  return created;
};

export class WindowFrame {
  window;
  #wland;
  #zoom;
  #isPlaced = false;
  #label = element('span', { className: 'screen-title-label' });
  #bar;
  #corner;

  constructor(wland, window, zoom) {
    this.#wland = wland;
    this.window = window;
    this.#zoom = zoom;
    const button = (icon, title, run) => element('button', { className: `codicon codicon-${icon}`, title, onclick: run });
    this.#bar = element('div', { className: 'screen-title' }, this.#label,
      button('chrome-maximize', 'Maximize', () => this.#maximize(true)),
      button('chrome-close', 'Close', () => wland.engine.close(window.conn, window.surface)));
    this.#bar.addEventListener('pointerdown', (event) => event.target.tagName !== 'BUTTON' && this.move(event, this.#zoom()));
    this.#bar.addEventListener('dblclick', () => this.#maximize(true));
    this.#corner = element('div', { className: 'screen-corner' });
    this.#corner.addEventListener('pointerdown', (event) => this.#resize(event));
    window.element.append(this.#bar, this.#corner);
  }

  get element() {
    return this.window.element;
  }

  get title() {
    const { title, key, appId } = this.window;
    return title !== key && title || appId || 'Program';
  }

  get isResizable() {
    const { minW, minH, maxW, maxH } = this.window;
    return !maxW || !maxH || minW !== maxW || minH !== maxH;
  }

  get outer() {
    return { width: this.element.offsetWidth, height: this.element.offsetHeight + (this.window.decorated ? TITLE_HEIGHT : 0) };
  }

  update(screen) {
    const { decorated, maximized, fullscreen } = this.window;
    const isFloating = !maximized && !fullscreen;
    this.#label.textContent = this.title;
    this.#bar.hidden = !decorated || !isFloating;
    this.#corner.hidden = this.#bar.hidden || !this.isResizable;
    if (isFloating && !this.#isPlaced) this.#center(screen);
  }

  #center({ width, height }) {
    const { width: ownWidth, height: ownHeight } = this.outer;
    const top = this.window.decorated ? TITLE_HEIGHT : 0;
    this.#place((width - ownWidth) / 2, Math.max(0, (height - ownHeight) / 2) + top);
  }

  #place(left, top) {
    const { conn, surface } = this.window;
    Object.assign(this.element.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });
    this.#wland.engine.setWindowPosition(conn, surface, left, top);
  }

  #maximize(isMaximized) {
    this.#wland.wm.setMaximized(this.window.conn, this.window.surface, isMaximized);
  }

  #drag({ pointerId, clientX, clientY }, zoom, follow) {
    const hold = this.#wland.input.grab(pointerId, { onEnd: () => window.removeEventListener('pointermove', onMove, true) });
    const onMove = (event) => event.pointerId === pointerId && follow((event.clientX - clientX) / zoom, (event.clientY - clientY) / zoom);
    if (hold.active) window.addEventListener('pointermove', onMove, true);
  }

  move(press, zoom) {
    if (this.window.maximized || this.window.fullscreen) return;
    const { offsetLeft, offsetTop } = this.element;
    this.#isPlaced = true;
    this.#drag(press, zoom, (x, y) => this.#place(offsetLeft + x, Math.max(this.window.decorated ? TITLE_HEIGHT : 0, offsetTop + y)));
  }

  #resize(press) {
    const { offsetWidth, offsetHeight } = this.element;
    const { conn, surface } = this.window;
    this.#isPlaced = true;
    this.#drag(press, this.#zoom(), (x, y) => this.#wland.engine.requestResize(conn, surface, Math.max(SMALLEST, offsetWidth + x), Math.max(SMALLEST, offsetHeight + y)));
  }
}
