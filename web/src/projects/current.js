import { HOME } from '../environment.js';

const VALID = /^[\w.@+-]+$/;
export const isValidName = (name) => VALID.test(name) && !/^\./.test(name);

const requested = new URLSearchParams(window.location.search).get('project');
export const NAME = requested && isValidName(requested) ? requested : 'project';
export const PROJECT = `${HOME}/${NAME}`;

export const addressOf = (name = 'project') => (name === 'project' ? '/' : `/?project=${encodeURIComponent(name)}`);
