const DELAYS = [300, 1000, 3000];
const UNREACHABLE = new Set([502, 503, 504]);

const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

export async function repeated(attempt, isTemporary = () => true) {
  for (const delay of DELAYS) {
    try {
      return await attempt();
    } catch (error) {
      if (!isTemporary(error)) throw error;
    }
    await wait(delay);
  }
  return attempt();
}

async function answered(url, options) {
  let unreachable;
  return repeated(async () => {
    await unreachable?.body?.cancel();
    const response = await fetch(url, options);
    if (!UNREACHABLE.has(response.status)) return response;
    unreachable = response;
    throw new Error(`${url}: ${response.status}`);
  }).catch((error) => {
    if (unreachable && !unreachable.bodyUsed) return unreachable;
    throw error;
  });
}

const versionOf = ({ headers }) => (headers.get('etag')?.startsWith('"') ? headers.get('etag') : headers.get('last-modified'));

function canResume({ method, headers }, response) {
  return method === 'GET' && response.status === 200 && response.body && !headers.has('range')
    && !response.headers.has('content-encoding') && versionOf(response);
}

function resuming(response, url, options) {
  const version = versionOf(response);
  let reader = response.body.getReader();
  let received = 0;

  const resume = async () => {
    const headers = new Headers(options.headers);
    headers.set('range', `bytes=${received}-`);
    headers.set('if-range', version);
    const rest = await answered(url, { ...options, headers });
    if (rest.status !== 206) throw new Error(`the download of ${url} was interrupted`);
    reader = rest.body.getReader();
  };

  const body = new ReadableStream({
    async pull(controller) {
      let failures = 0;
      for (;;) {
        try {
          const { done, value } = await reader.read();
          if (done) return controller.close();
          received += value.length;
          return controller.enqueue(value);
        } catch (error) {
          if (failures++ === DELAYS.length) throw error;
          await resume();
        }
      }
    },
    cancel: (reason) => reader.cancel(reason),
  }, { highWaterMark: 0 });
  return new Response(body, response);
}

export async function fetchTwice(url, options) {
  if (options.method !== 'GET') return fetch(url, options);
  return fetch(url, options).catch(() => wait(DELAYS[0]).then(() => fetch(url, options)));
}

export async function fetchPersistently(url, options) {
  if (options.method !== 'GET' && options.method !== 'HEAD') return fetch(url, options);
  const response = await answered(url, options);
  return canResume(options, response) ? resuming(response, url, options) : response;
}
