export const failure = (Type, code, message) => Object.assign(new Type(message), { code });
export const sslFailure = (code, number, routines, reason) => Object.assign(new Error(`error:${number}:${routines}::${reason}`), { code, library: routines.replace(' routines', ''), reason });
export const wrongArgument = (name, expected, given) => failure(TypeError, 'ERR_INVALID_ARG_TYPE', `The "${name}" argument must be ${expected}. Received ${given === null ? 'null' : typeof given}`);
