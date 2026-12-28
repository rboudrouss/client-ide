import { OPENGL_DRIVER } from '../environment.js';
import startRelay from './screen.sh?raw';

const FIRST_PORT = 1100;
const DIRECTORY = '/run/user/1000';
const GRAPHICS = '--dmabuf virtgpu:/dev/dri/renderD128 --no-fence-wait';
const GPU_LIBRARIES = '/usr/lib/client-ide/mesa';
const LIBRARY_PATHS = '/etc/ld-musl-aarch64.path';
const OPAQUE = new Set(['XR24', 'XB24']);
const UPSIDE_DOWN = 1;
const PICTURE = { type: 'image/webp', quality: 0.9 };

export const prepareScreens = ({ hasGpu }) => `
  install -d -m 755 /run/user
  install -d -m 700 -o user -g user ${DIRECTORY}
  install -d -m 1777 /tmp/.X11-unix
  ln -sfn ${OPENGL_DRIVER} /run/opengl-driver
  ${hasGpu ? `echo ${GPU_LIBRARIES}:/lib:/usr/local/lib:/usr/lib > ${LIBRARY_PATHS}` : `rm -f ${LIBRARY_PATHS}`}
`;

const nameOf = (format) => String.fromCharCode(...new Uint8Array(new Uint32Array([format]).buffer));

async function compressed(image) {
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext('2d').drawImage(image, 0, 0);
  image.close();
  return (await canvas.convertToBlob(PICTURE)).bytes();
}

export class Screen {
  static #count = 0;
  #vm;
  #listener;
  #relay;
  #isFar;
  #buffers = new Map();

  constructor(vm, { isFar, onConnection }) {
    const number = ++Screen.#count;
    const port = FIRST_PORT + number;
    this.#vm = vm;
    this.#isFar = isFar;
    this.#listener = vm.vsock.listen(port, onConnection);
    this.#relay = vm.spawn('sh', ['-c', startRelay, 'screen', String(port), String(number), vm.gl?.gpu ? GRAPHICS : ''], { env: { XDG_RUNTIME_DIR: DIRECTORY }, pty: false });
    this.environment = {
      XDG_RUNTIME_DIR: DIRECTORY,
      XDG_SESSION_TYPE: 'wayland',
      WAYLAND_DISPLAY: `wayland-${number}`,
      DISPLAY: `:${number}`,
      GDK_BACKEND: 'wayland,x11',
      GSK_RENDERER: 'cairo',
      QT_QPA_PLATFORM: 'wayland;xcb',
      _JAVA_AWT_WM_NONREPARENTING: '1',
      SDL_AUDIO_DEVICE_SAMPLE_FRAMES: '2048',
      SDL_VIDEODRIVER: 'wayland,x11',
      SDL_VIDEO_WAYLAND_PREFER_LIBDECOR: '1',
      MESA_GL_VERSION_OVERRIDE: '3.3',
      MESA_GLSL_VERSION_OVERRIDE: '330',
    };
  }

  async open({ id, size }) {
    const buffer = await this.#vm.shm.openId(id);
    if (buffer.size !== size) throw new Error(`Buffer ${id} has ${buffer.size} bytes instead of ${size}.`);
    this.#buffers.set(id, buffer);
  }

  read(id, spans) {
    const buffer = this.#buffers.get(id);
    return Promise.all(spans.map(({ offset, length }) => buffer.read(offset, length)));
  }

  close(id) {
    this.#buffers.get(id)?.close();
    this.#buffers.delete(id);
  }

  async picture({ resource, width, height, format, flags, offset }) {
    if (offset) return null;
    const image = await this.#vm.gl.gpu.image(resource, { width, height, opaque: OPAQUE.has(nameOf(format)), flipY: Boolean(flags & UPSIDE_DOWN) });
    return image && this.#isFar ? compressed(image) : image;
  }

  async stop() {
    this.#listener.close();
    this.#buffers.forEach((buffer) => buffer.close());
    (await this.#relay).close();
  }
}
