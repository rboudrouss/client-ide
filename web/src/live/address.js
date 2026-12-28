const LIVE = /^#live=([\w-]+)\.([\w-]+)\.([\w.@+-]+)$/;
const URL_SAFE = { alphabet: 'base64url', omitPadding: true };

const [, room, key, project] = LIVE.exec(globalThis.location?.hash ?? '') ?? [];
export const LIVE_SESSION = room && { room, key: Uint8Array.fromBase64(key, URL_SAFE), project };

export const newName = () => crypto.getRandomValues(new Uint8Array(16)).toBase64(URL_SAFE);
export const linkTo = (session) => `${window.location.origin}/#live=${session.room}.${session.key.toBase64(URL_SAFE)}.${session.project}`;
export const relayOf = (name) => new URL(`/api/live/${name}`, window.location.origin.replace(/^http/, 'ws'));
