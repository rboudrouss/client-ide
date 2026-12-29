const PINNED = /^\/(assets|wasm|api|proxy)\//;
const WITH_RANDOM_PARAMETERS = /^\/extensions-host\//;
const DECIDED = ['force-cache', 'only-if-cached', 'no-store', 'reload'];

async function fetchOrRemember(address, request) {
  try {
    return await fetch(address === request.url ? request : address);
  } catch (error) {
    const remembered = await fetch(address, { headers: request.headers, cache: 'force-cache' }).catch(() => undefined);
    if (remembered?.ok) return remembered;
    throw error;
  }
}

async function withoutParameters(request) {
  const { origin, pathname } = new URL(request.url);
  const response = await fetchOrRemember(origin + pathname, request);
  return new Response(response.body, response);
}

export function answerOffline(event) {
  const { request } = event;
  const { pathname } = new URL(request.url);
  if (request.method !== 'GET' || PINNED.test(pathname) || DECIDED.includes(request.cache)) return;
  event.respondWith(WITH_RANDOM_PARAMETERS.test(pathname) ? withoutParameters(request) : fetchOrRemember(request.url, request));
}
