const NEXT = 'client-ide-next';
const LIFETIME = 60_000;

const isWhole = ({ method, headers }) => method === 'GET' && !headers.has('range') && !headers.has('if-modified-since');

export function readingAhead(answer) {
  const ahead = new Map();

  const forget = (url) => {
    const { response, timer } = ahead.get(url);
    clearTimeout(timer);
    ahead.delete(url);
    return response;
  };

  const start = (url, headers) => {
    const response = answer({ method: 'GET', url, headers });
    response.catch(() => {});
    const timer = setTimeout(() => forget(url).then(({ body }) => body?.cancel(), () => {}), LIFETIME);
    ahead.set(url, { response, timer });
  };

  return (request) => {
    const headers = new Headers(request.headers);
    const next = headers.get(NEXT)?.split(' ').map((url) => new URL(url).href) ?? [];
    headers.delete(NEXT);
    const again = () => answer({ ...request, headers });
    const url = new URL(request.url).href;
    const answered = isWhole(request) && ahead.has(url) ? forget(url).catch(again) : again();
    if (isWhole(request)) next.filter((address) => !ahead.has(address)).forEach((address) => start(address, headers));
    return answered;
  };
}
