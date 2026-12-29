import { answerFromBrowser } from '../../network/fetch.js';
import { canUnpack, unpacking } from './unpack.js';

const AHEAD = 32 << 20;

self.onmessage = async ({ data: { id, url, compression } }) => {
  try {
    const response = await answerFromBrowser({ method: 'GET', url, headers: new Headers() });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const unpacked = canUnpack(compression) ? response.body.pipeThrough(await unpacking(compression)) : response.body;
    const stream = unpacked.pipeThrough(new TransformStream({}, undefined, new ByteLengthQueuingStrategy({ highWaterMark: AHEAD })));
    self.postMessage({ id, stream }, [stream]);
  } catch ({ message }) {
    self.postMessage({ id, message });
  }
};
