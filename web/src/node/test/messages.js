import util from '../util.js';
import { FAILURE } from './tests.js';

const INSPECT = Symbol.for('nodejs.util.inspect.custom');
const KEPT = ['name', 'code', 'operator'];

function plain(value) {
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') return { shown: util.inspect(value) };
  try {
    return { value: JSON.parse(JSON.stringify(value)) };
  } catch {
    return { shown: util.inspect(value) };
  }
}
const restored = ({ value, shown }) => shown ?? value;

function sentError({ message, failureType, cause }) {
  if (!(cause instanceof Error)) return { message, failureType, text: String(cause) };
  const kept = Object.fromEntries(KEPT.filter((name) => cause[name] !== undefined).map((name) => [name, String(cause[name])]));
  const compared = Object.fromEntries(['expected', 'actual'].filter((name) => name in cause).map((name) => [name, plain(cause[name])]));
  return { message, failureType, cause: { message: cause.message, stack: cause.stack, shown: util.inspect(cause), kept, compared } };
}

function receivedError({ message, failureType, text, cause }) {
  const error = cause && Object.assign(new Error(cause.message), cause.kept, { stack: cause.stack, ...Object.fromEntries(Object.entries(cause.compared).map(([name, value]) => [name, restored(value)])) });
  if (error) Object.defineProperty(error, INSPECT, { value: () => cause.shown });
  return Object.assign(new Error(message), { code: FAILURE, failureType, cause: error ?? text });
}

export function sentEvent({ type, data }) {
  const { error } = data.details ?? {};
  return { testEvent: { type, data: error ? { ...data, details: { ...data.details, error: sentError(error) } } : data } };
}

export function receivedEvent({ type, data }) {
  const { error } = data.details ?? {};
  return { type, data: error ? { ...data, details: { ...data.details, error: receivedError(error) } } : data };
}
