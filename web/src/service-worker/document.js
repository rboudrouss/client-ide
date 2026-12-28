export function prepareDocument() {
  const [prefix, machine, ownPort] = /^\/port\/([0-9a-f]+)\/(\d+)/.exec(window.location.pathname) ?? [];
  if (!prefix) return;
  const { origin, host, href } = window.location;
  window.history.replaceState(window.history.state, '', origin + href.slice(origin.length + prefix.length));

  const Native = window.WebSocket;
  const portOf = (url) => {
    if (url.host === host) return Number(ownPort);
    return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])$/.test(url.hostname) ? Number(url.port || 80) : undefined;
  };

  class MachineSocket extends EventTarget {
    url;
    readyState = Native.CONNECTING;
    bufferedAmount = 0;
    binaryType = 'blob';
    extensions = '';
    protocol = '';
    onopen = null;
    onmessage = null;
    onerror = null;
    onclose = null;
    #channel;

    constructor({ href: address, pathname, search }, port, protocols) {
      super();
      this.url = address;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ ports: [channel] }) => (channel ? this.#attach(channel) : this.#closed({ code: 1006, reason: '', wasClean: false }));
      window.navigator.serviceWorker.controller.postMessage({ machine, port, path: pathname + search, protocols }, [port2]);
      window.addEventListener('pagehide', () => this.close());
    }

    #attach(channel) {
      this.#channel = channel;
      channel.onmessage = ({ data: { type, ...details } }) => {
        if (type === 'open') this.#opened(details);
        else if (type === 'message') this.#received(details);
        else this.#closed(details);
      };
      if (this.readyState === Native.CLOSING) this.#channel.postMessage({ close: [] });
    }

    #opened({ protocol }) {
      if (this.readyState !== Native.CONNECTING) return;
      Object.assign(this, { readyState: Native.OPEN, protocol });
      this.#fire(new Event('open'));
    }

    #received({ data }) {
      if (this.readyState !== Native.OPEN) return;
      const bytes = this.binaryType === 'blob' ? (content) => new Blob([content]) : (content) => content.slice().buffer;
      this.#fire(new MessageEvent('message', { data: typeof data === 'string' ? data : bytes(data), origin: new URL(this.url).origin }));
    }

    #closed(details) {
      if (this.readyState === Native.CLOSED) return;
      this.readyState = Native.CLOSED;
      if (!details.wasClean) this.#fire(new Event('error'));
      this.#fire(new CloseEvent('close', details));
    }

    #fire(event) {
      this[`on${event.type}`]?.call(this, event);
      this.dispatchEvent(event);
    }

    send(data) {
      if (this.readyState === Native.CONNECTING) throw new DOMException('The connection is not open yet.', 'InvalidStateError');
      if (this.readyState === Native.OPEN) this.#channel.postMessage({ data });
    }

    close(...reason) {
      if (this.readyState >= Native.CLOSING) return;
      this.readyState = Native.CLOSING;
      this.#channel?.postMessage({ close: reason });
    }
  }
  Object.setPrototypeOf(MachineSocket.prototype, Native.prototype);

  window.WebSocket = new Proxy(Native, {
    construct(target, [address, protocols = []]) {
      const url = new URL(address, window.location.href);
      url.protocol = url.protocol.replace('http', 'ws');
      const port = portOf(url);
      return port ? new MachineSocket(url, port, [protocols].flat()) : new target(address, protocols);
    },
  });
}
