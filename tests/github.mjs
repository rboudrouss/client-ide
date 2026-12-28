import { openIde } from './browser.mjs';

const { page, test, inGuest, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const TOKEN = 'ghp_test';
const SCOPES = 'repo, workflow, user:email, read:user';
const REPOSITORY = { name: 'project', full_name: 'someone/project', owner: { login: 'someone' }, default_branch: 'main', clone_url: 'https://github.com/someone/project.git', ssh_url: 'git@github.com:someone/project.git', html_url: 'https://github.com/someone/project', description: 'A repository' };
const asked = [];
const answers = {
  'GET /': {},
  'GET /user': { id: 7, login: 'someone', name: 'Someone' },
  'GET /user/repos': [REPOSITORY],
  'POST /user/repos': REPOSITORY,
};
await page.context().route('https://api.github.com/**', (route) => {
  const request = route.request();
  const { pathname } = new URL(request.url());
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-expose-headers': 'X-OAuth-Scopes', 'x-oauth-scopes': SCOPES };
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  asked.push({ path: `${request.method()} ${pathname}`, token: request.headers().authorization?.split(' ')[1], body: request.postDataJSON() });
  const answer = answers[`${request.method()} ${pathname}`];
  return route.fulfill({ status: answer ? 200 : 404, headers, json: answer ?? { message: 'Not Found' } });
});
await page.context().route('https://github.com/**', (route) => route.fulfill({ body: 'a page of GitHub' }));

const requested = async (wanted) => {
  for (const start = Date.now(); Date.now() - start < 10_000; await page.waitForTimeout(100)) {
    const found = asked.find(({ path }) => path === wanted);
    if (found) return found;
  }
  throw new Error(`${wanted} was not requested: ${JSON.stringify(asked)}`);
};
const choose = (text) => page.locator('.quick-input-list').getByText(text).first().click({ timeout: 10_000 });
const answerDialog = (name) => page.locator('.monaco-dialog-box').getByRole('button', { name }).click({ timeout: 10_000 });

await test('the guest starts', guestReady);
await test('a token signs in to GitHub', async () => {
  await palette('Git: Clone');
  await choose('Clone from GitHub');
  await answerDialog('Allow');
  const opened = page.context().waitForEvent('page');
  await answerDialog('Continue to GitHub');
  const { searchParams } = new URL((await opened).url());
  if (searchParams.get('scopes') !== 'read:user,repo,user:email,workflow') throw new Error(`asked for ${searchParams}`);
  await page.bringToFront();
  await page.locator('.quick-input-widget').getByPlaceholder(/^ghp_/).fill(TOKEN);
  await page.keyboard.press('Enter');
  await requested('GET /user/repos');
  await palette('Git: Clone');
  await choose('Clone from GitHub');
  await page.locator('.quick-input-list').getByText('someone/project', { exact: true }).waitFor({ timeout: 10_000 });
  await page.keyboard.press('Escape');
});
await test('the project is published after a reload', async () => {
  await page.reload();
  await guestReady();
  await inGuest('git config --global user.name Someone; git config --global user.email someone@example.com');
  await page.waitForTimeout(3000);
  await palette('Publish to GitHub');
  await choose('private repository');
  await page.locator('.quick-input-widget').getByRole('button', { name: 'OK' }).click({ timeout: 10_000 });
  const { token, body } = await requested('POST /user/repos');
  if (token !== TOKEN || body.name !== 'project' || !body.private) throw new Error(JSON.stringify({ token, body }));
});
await finish();
