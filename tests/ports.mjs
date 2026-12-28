import { openIde } from './browser.mjs';

const { page, test, palette, inGuest, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const SERVER = `
const { createServer } = require('node:http');
const pages = {
  '/': ['text/html', '<link rel="stylesheet" href="/style.css"><h1>loading</h1><form method="post" action="/form"><input name="a" value="b"><button>Send</button></form><script type="module" src="/app.js"></script>'],
  '/style.css': ['text/css', '@import "/more.css";'],
  '/more.css': ['text/css', 'h1 { color: rgb(1, 2, 3); }'],
  '/app.js': ['text/javascript', 'const { text } = await (await fetch("/data?x=1")).json(); document.querySelector("h1").textContent = text;'],
};
createServer((request, response) => {
  if (request.url.startsWith('/data')) return response.end(JSON.stringify({ text: 'from ' + request.url }));
  if (request.url === '/form') return request.on('data', (data) => response.end('received ' + data));
  if (request.url.startsWith('/old')) return response.writeHead(302, { location: '/' }).end();
  const [type, content] = pages[request.url.split('?')[0]] ?? ['text/plain', 'missing'];
  response.writeHead(200, { 'content-type': type }).end(content);
}).listen(4567, () => console.log('ready on http://localhost:4567/'));
`;
const preview = async (selector, text = '') => {
  for (const start = Date.now(); Date.now() - start < 20_000; await page.waitForTimeout(100)) {
    for (const frame of page.frames().filter((candidate) => /\/port\/[0-9a-f]+\/4567\//.test(candidate.url()))) {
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
await finish();
