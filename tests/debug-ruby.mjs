import { openIde } from './browser.mjs';

const { page, test, inGuest, until, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const stopsAt = async (file, line, value) => {
  await page.keyboard.press('Control+p');
  await page.keyboard.insertText(file);
  await page.locator('.quick-input-list').getByText(file, { exact: true }).first().click();
  await page.getByRole('tab', { name: file }).waitFor();
  await page.locator('.editor-instance .view-line').nth(line - 1).click();
  await page.keyboard.press('F9');
  await page.keyboard.press('F5');
  await page.locator('.editor-instance .debug-top-stack-frame-line').waitFor({ timeout: 180_000 });
  const locals = page.getByRole('treeitem', { name: /Local variables/ });
  await until(async () => {
    if (await page.getByRole('treeitem', { name: value }).isVisible()) return true;
    if (await locals.getAttribute('aria-expanded') === 'false') await locals.locator('.monaco-tl-twistie').click();
    return false;
  });
};
const continues = async () => {
  await page.keyboard.press('F5');
  await page.locator('.debug-toolbar').waitFor({ state: 'hidden', timeout: 30_000 });
};

await test('the guest starts', guestReady);
await test('Ruby is installed', async () => {
  const { stderr, code } = await inGuest('apk add ruby ruby-bundler');
  if (code) throw new Error(stderr);
});
await test('a file stops at a breakpoint without any configuration', async () => {
  await inGuest('cat > twice.rb', 'def twice(n)\n  result = n * 2\n  puts "twice: #{result}"\nend\n\ntwice(21)\n');
  await stopsAt('twice.rb', 3, /^result.*42/);
});
await test('it continues to the end', continues);
await test('a project whose Gemfile lacks the debugger too', async () => {
  await inGuest('mkdir spec; cat > Gemfile', 'source "https://rubygems.org"\ngem "rspec"\n');
  await inGuest('cat > spec/sum_spec.rb', 'RSpec.describe Array do\n  it "adds" do\n    total = [40, 2].sum\n    expect(total).to eq 42\n  end\nend\n');
  await stopsAt('sum_spec.rb', 4, /^total.*42/);
  const { stdout } = await inGuest('cat Gemfile; ls');
  if (/debug|lock/.test(stdout)) throw new Error(`the project has changed: ${stdout}`);
});
await test('it continues to the end too', continues);
await finish();
