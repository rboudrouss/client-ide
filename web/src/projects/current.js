import { HOME } from '../environment.js';

const VALID = /^[\w.@+-]+$/;
export const isValidName = (name) => VALID.test(name) && !/^\./.test(name);

const parameters = new URLSearchParams(window.location.search);
const requested = parameters.get('project');
const EMBEDDED_RUNNING = 'run';
export const IS_EMBEDDED = parameters.has('embed');
export const isWaitingToRun = () => IS_EMBEDDED && parameters.get('embed') !== EMBEDDED_RUNNING;

export function runningAddress() {
  const address = new URL(window.location.href);
  address.searchParams.set('embed', EMBEDDED_RUNNING);
  return address.href;
}
export const NAME = requested && isValidName(requested) ? requested : 'project';
export const PROJECT = `${HOME}/${NAME}`;

export function addressOf(name = 'project') {
  const kept = new URLSearchParams();
  if (name !== 'project') kept.set('project', name);
  if (IS_EMBEDDED) kept.set('embed', EMBEDDED_RUNNING);
  return kept.size ? `/?${kept}` : '/';
}
