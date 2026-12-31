import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readingAhead } from '../web/src/network/read-ahead.js';

const requested = [];
let failing = false;
const answer = readingAhead(async ({ url, headers }) => {
  requested.push([url, headers.get('accept'), headers.has('client-ide-next')]);
  if (failing) throw new Error('no network');
  return new Response(url);
});
const get = async (url, next) => (await answer({ method: 'GET', url, headers: new Headers({ accept: '*/*', ...(next && { 'client-ide-next': next }) }) })).text();
const last = () => requested.splice(0).map(([url]) => url);

test('what comes next is requested once, before it is asked', async () => {
  assert.equal(await get('https://a.test/1', 'https://a.test/2 https://a.test/c++-3'), 'https://a.test/1');
  assert.deepEqual(requested, [1, 2, 'c++-3'].map((name) => [`https://a.test/${name}`, '*/*', false]));
  last();
  assert.equal(await get('https://a.test/2', 'https://a.test/c++-3 https://a.test/4'), 'https://a.test/2');
  assert.deepEqual(last(), ['https://a.test/4']);
  assert.equal(await get('https://a.test/c++-3'), 'https://a.test/c++-3');
  assert.deepEqual(last(), []);
  assert.equal(await get('https://a.test/2'), 'https://a.test/2');
  assert.deepEqual(last(), ['https://a.test/2']);
});

test('a request that failed in advance is made again', async () => {
  const first = get('https://a.test/5', 'https://a.test/6');
  failing = true;
  await first;
  await get('https://a.test/7', 'https://a.test/8').catch(() => {});
  failing = false;
  assert.equal(await get('https://a.test/8'), 'https://a.test/8');
});
