import { HOME } from '../environment.js';
import { LIVE_SESSION } from '../live/address.js';

const VALID = /^[\w.@+-]+$/;
export const isValidName = (name) => VALID.test(name) && !/^\./.test(name);

const parameters = new URLSearchParams(window.location.search);
const requested = LIVE_SESSION?.project ?? parameters.get('project');
const EMBEDDED_RUNNING = 'run';
export const IS_EMBEDDED = parameters.has('embed');
export const isWaitingToRun = () => IS_EMBEDDED && parameters.get('embed') !== EMBEDDED_RUNNING;

export const isLeaving = () => Boolean(window.location.hash) || parameters.has('open') || (parameters.has('language') && !parameters.has('project'));

export function runningAddress() {
  const address = new URL(window.location.href);
  address.searchParams.set('embed', EMBEDDED_RUNNING);
  return address.href;
}
export const NAME = requested && isValidName(requested) ? requested : 'project';
export const PROJECT = `${HOME}/${NAME}`;

export function addressOf(name = 'project') {
  if (LIVE_SESSION && name === NAME) return `/${window.location.hash}`;
  const kept = new URLSearchParams();
  if (name !== 'project') kept.set('project', name);
  if (IS_EMBEDDED) kept.set('embed', EMBEDDED_RUNNING);
  return kept.size ? `/?${kept}` : '/';
}
