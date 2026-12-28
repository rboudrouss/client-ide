import { ENVIRONMENT } from '../environment.js';

let added = {};

export const projectEnvironment = () => ({ ...ENVIRONMENT, ...added });
export const addToEnvironment = (variables) => { added = variables; };
