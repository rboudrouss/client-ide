export function completeMessagePorts(activity) {
  const { prototype } = MessagePort;
  const { close } = prototype;
  const holds = new WeakMap();
  const listeners = new WeakMap();

  const add = (port, name, listener, options) => {
    const wrapped = name === 'message' ? ({ data }) => listener.call(port, data) : () => listener.call(port);
    if (!listeners.has(port)) listeners.set(port, new Map());
    listeners.get(port).set(listener, wrapped);
    port.addEventListener(name, wrapped, options);
    if (name === 'message') {
      port.start();
      port.ref();
    }
    return port;
  };

  Object.assign(prototype, {
    ref() {
      if (!holds.has(this)) holds.set(this, activity.hold());
    },
    unref() {
      holds.get(this)?.();
      holds.delete(this);
    },
    on(name, listener) {
      return add(this, name, listener);
    },
    once(name, listener) {
      return add(this, name, listener, { once: true });
    },
    off(name, listener) {
      this.removeEventListener(name, listeners.get(this)?.get(listener));
      listeners.get(this)?.delete(listener);
      if (name === 'message' && !listeners.get(this)?.size) this.unref();
      return this;
    },
    close() {
      close.call(this);
      this.unref();
    },
  });
  Object.assign(prototype, { addListener: prototype.on, removeListener: prototype.off });
}
