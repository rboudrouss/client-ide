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
const frame = () => page.frames().find((candidate) => /\/port\/[0-9a-f]+\/4567\//.test(candidate.url()));
const preview = async (selector) => {
  for (let attempt = 0; attempt < 100 && !frame(); attempt++) await page.waitForTimeout(100);
  if (!frame()) throw new Error('no preview');
  return frame().locator(selector);
};

await test('the guest starts', guestReady);
await test('a server started in the terminal is announced', async () => {
  await inGuest('cat > server.js', SERVER);
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type('node server.js\n');
  await page.locator('.notifications-toasts').getByRole('button', { name: 'Open Preview' }).click({ timeout: 30_000 });
});
await test('its pages, styles, scripts and data are shown', async () => {
  const title = await preview('h1');
  await title.getByText('from /data?x=1').waitFor({ timeout: 20_000 });
  const colour = await title.evaluate((element) => getComputedStyle(element).color);
  if (colour !== 'rgb(1, 2, 3)') throw new Error(colour);
});
await test('a form is sent', async () => {
  await (await preview('button')).click();
  await (await preview('body')).getByText('received a=b').waitFor({ timeout: 10_000 });
});
await test('a redirection is followed in a new tab', async () => {
  const tab = await page.context().newPage();
  await tab.goto(new URL(frame().url().replace('/form', '/old')).href);
  await tab.getByText('from /data?x=1').waitFor({ timeout: 10_000 });
  await tab.close();
});
await test('the command finds the port', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await palette('Ports: Open Preview...');
  await (await preview('h1')).getByText('from /data?x=1').waitFor({ timeout: 20_000 });
});
await finish();
