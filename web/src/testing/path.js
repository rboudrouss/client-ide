export const stepsOf = (id) => id.split('::').map((_, index, names) => names.slice(0, index + 1).join('::'));
