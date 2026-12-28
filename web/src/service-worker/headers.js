const ISOLATION = { 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-resource-policy': 'cross-origin' };
const DROPPED = ['content-length', 'set-cookie', 'x-frame-options'];
const POLICIES = ['content-security-policy', 'content-security-policy-report-only'];

export function headersFor(received = []) {
  const headers = new Headers(received.filter(([name]) => !DROPPED.includes(name)));
  for (const [name, value] of Object.entries(ISOLATION)) headers.set(name, value);
  for (const name of POLICIES.filter((policy) => headers.has(policy))) headers.set(name, headers.get(name).replace(/(^|;)\s*frame-ancestors[^;]*/gi, ''));
  return headers;
}

export const cookies = async () => (await cookieStore.getAll()).map(({ name, value }) => `${name}=${value}`).join('; ');

const hasExpired = (attributes) => attributes.some((attribute) => {
  const [name, value] = attribute.split('=').map((part) => part.trim());
  return (/^max-age$/i.test(name) && Number(value) <= 0) || (/^expires$/i.test(name) && Date.parse(value) <= Date.now());
});

export async function keepCookies(received) {
  for (const [, cookie] of received.filter(([name]) => name === 'set-cookie')) {
    const [pair, ...attributes] = cookie.split(';');
    const name = pair.slice(0, pair.indexOf('=')).trim();
    const value = pair.slice(pair.indexOf('=') + 1).trim();
    await (hasExpired(attributes) ? cookieStore.delete(name) : cookieStore.set(name, value)).catch((error) => console.warn(`The cookie ${name} is not kept:`, error));
  }
}
