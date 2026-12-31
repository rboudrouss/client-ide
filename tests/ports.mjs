import { openIde } from './browser.mjs';

const { page, test, palette, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const SERVER = `
const { createServer } = require('node:http');
const { createHash } = require('node:crypto');
const pages = {
  '/': ['text/html', '<link rel="stylesheet" href="/style.css"><h1>loading</h1><form method="post" action="/form"><input name="a" value="b"><button>Send</button></form><script type="module" src="/app.js"></script>'],
  '/style.css': ['text/css', '@import "/more.css";'],
  '/more.css': ['text/css', 'h1 { color: rgb(1, 2, 3); }'],
  '/app.js': ['text/javascript', 'const { text } = await (await fetch("/data?x=1")).json(); document.querySelector("h1").textContent = text;'],
};
createServer((request, response) => {
  if (request.url.startsWith('/data')) return response.end(JSON.stringify({ text: 'from ' + request.url }));
  if (request.url === '/login') return response.writeHead(302, { location: '/about', 'set-cookie': ['session=abc; HttpOnly; Path=/', 'theme=dark; Max-Age=60'] }).end();
  if (request.url === '/logout') return response.writeHead(302, { location: '/about', 'set-cookie': 'session=; Expires=Thu, 01 Jan 1970 00:00:00 GMT' }).end();
  if (request.url === '/about') return response.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY' }).end('<!doctype html><h1></h1><p>' + request.headers.cookie + '</p><script>document.querySelector("h1").textContent = location.pathname + " " + document.compatMode</script>');
  if (request.url === '/form') return request.on('data', (data) => response.end('received ' + data));
  if (request.url.startsWith('/old')) return response.writeHead(302, { location: '/' }).end();
  const [type, content] = pages[request.url.split('?')[0]] ?? ['text/plain', 'missing'];
  response.writeHead(200, { 'content-type': type }).end(content);
}).on('upgrade', ({ headers, url }, socket) => {
  const accept = createHash('sha1').update(headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Protocol: ' + headers['sec-websocket-protocol'], 'Sec-WebSocket-Accept: ' + accept, '', ''].join('\\r\\n'));
  const send = (text) => socket.write(Buffer.concat([Buffer.from([0x81, text.length]), Buffer.from(text)]));
  send(url + ' ' + headers.cookie);
  socket.on('data', (frame) => {
    if ((frame[0] & 15) === 8) return socket.end(Buffer.from([0x88, 0]));
    const length = frame[1] & 127;
    send('echo ' + frame.subarray(6, 6 + length).map((byte, index) => byte ^ frame[2 + index % 4]));
  });
}).listen(4567, () => console.log('ready on http://localhost:\\x1b[1m4567\\x1b[22m/'));
`;
const preview = async (selector, text = '') => {
  for (const start = Date.now(); Date.now() - start < 20_000; await page.waitForTimeout(100)) {
    for (const frame of page.frames().filter((candidate) => /^https?:\/\/(ports\.|[^./]+-ports\.)[^/]+\/(?!ports\.html)/.test(candidate.url()))) {
      const found = frame.locator(selector).filter({ hasText: text });
      if (await found.isVisible().catch(() => false)) return { frame, found };
    }
  }
  throw new Error(`no ${selector} in the preview`);
};

await test('the guest starts', guestReady);
await test('a server started in the terminal is announced', async () => {
  await inGuest('cat > server.js', SERVER);
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type('node server.js\n');
  await page.locator('.notifications-toasts').getByRole('button', { name: 'Open Preview' }).click({ timeout: 30_000 });
});
await test('its pages, styles, scripts and data are shown', async () => {
  const { found } = await preview('h1', 'from /data?x=1');
  const colour = await found.evaluate((element) => getComputedStyle(element).color);
  if (colour !== 'rgb(1, 2, 3)') throw new Error(colour);
});
await test('they cannot reach the IDE', async () => {
  const { frame } = await preview('h1');
  const answer = await frame.evaluate(() => { try { return typeof window.top.vm; } catch (error) { return error.name; } });
  if (answer !== 'SecurityError') throw new Error(answer);
});
await test('a form is sent', async () => {
  await (await preview('button')).found.click();
  await preview('body', 'received a=b');
});
await test('a page sees its own address, and keeps its cookies', async () => {
  const { frame } = await preview('body');
  await frame.evaluate(() => window.location.assign('/login'));
  await preview('h1', '/about CSS1Compat');
  const { found } = await preview('p', 'session=abc');
  if (!(await found.textContent()).includes('theme=dark')) throw new Error(await found.textContent());
});
await test('a page talks to its server over a WebSocket', async () => {
  const { frame } = await preview('h1', '/about');
  const messages = await frame.evaluate(() => new Promise((resolve, reject) => {
    const received = [];
    const socket = new WebSocket(`ws://${window.location.host}/live?x=1`, 'chat');
    socket.onopen = () => socket.send('hello');
    socket.onerror = () => reject(new Error('failed'));
    socket.addEventListener('message', ({ data }) => {
      received.push(data);
      if (received.length === 2) socket.close(1000);
    });
    socket.onclose = () => resolve([socket.protocol, socket instanceof WebSocket, ...received].join('|'));
  }));
  if (!/^chat\|true\|\/live\?x=1 .*session=abc.*\|echo hello$/.test(messages)) throw new Error(messages);
});
await test('a cookie is removed, and a reload stays on the page', async () => {
  const { frame } = await preview('h1', '/about');
  await frame.evaluate(() => window.location.assign('/logout'));
  await preview('p', /^theme=dark$/);
  await (await preview('h1', '/about')).frame.evaluate(() => window.location.reload());
  await page.waitForTimeout(1000);
  await preview('h1', '/about');
  await frame.evaluate(() => window.location.assign('/'));
});
await test('a redirection is followed in a new tab', async () => {
  const tab = await page.context().newPage();
  const { frame } = await preview('body');
  await tab.goto(new URL('./old', frame.url()).href);
  await tab.getByText('from /data?x=1').waitFor({ timeout: 10_000 });
  await tab.close();
});
await test('the command finds the port', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await palette('Ports: Open Preview...');
  await preview('h1', 'from /data?x=1');
});
await test('a server started again is announced again', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(500);
  await page.keyboard.type('node server.js\n');
  await page.locator('.notifications-toasts').getByRole('button', { name: 'Open Preview' }).click({ timeout: 30_000 });
  await preview('h1', 'from /data?x=1');
});
await test('a server which names its address long before it listens is announced', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(500);
  await page.keyboard.type('echo http://localhost:4568; sleep 9; node -e "http.createServer((_, answer) => answer.end()).listen(4568)"\n');
  await page.locator('.notifications-toasts').getByText('port 4568').waitFor({ timeout: 30_000 });
});
await finish();
