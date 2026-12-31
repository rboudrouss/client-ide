import { openIde } from './browser.mjs';

const { page, test, inGuest, untilFile, palette, guestReady, finish } = await openIde({ screenshots: process.argv[2] });
const INSTALLED = 240_000;
const inTree = (name) => page.locator('.test-explorer').getByRole('treeitem', { name }).first();
const SPEC = `RSpec.describe String, "#upcase" do
  shared_examples "a word" do
    it "has letters" do
      expect(subject).to match(/[a-z]/i)
    end
  end

  subject { "one" }

  it "changes the case" do
    expect("one".upcase).to eq "One"
  end

  context "without letters" do
    [1, 22].each do |number|
      it "keeps #{number}" do
        expect(number.to_s.upcase.size).to eq 1
      end
    end
  end

  it_behaves_like "a word"
end
`;
const TESTS = `require "minitest/autorun"

class WordsTest < Minitest::Test
  def test_size
    assert_equal 4, "four".size
  end

  def test_case
    assert_equal "Four", "four".upcase
  end

  def helper = 1
end
`;

await test('the guest starts', guestReady);
await test('Ruby is installed with an example', async () => {
  await page.goto(new URL('/?language=Ruby', page.url()).href);
  await page.waitForURL('**/?project=*');
  await page.getByRole('tab', { name: 'hello.rb' }).waitFor({ timeout: INSTALLED });
  await guestReady();
});
await test('the native ruby runs it', async () => {
  await page.locator('.terminal .xterm-screen').first().click();
  await page.keyboard.type(' > /tmp/output; readlink /usr/bin/ruby >> /tmp/output\n');
  await untilFile('/tmp/output', 'Hello from Ruby\n/opt/wasm/ruby/ruby', INSTALLED);
});
await test('its server shows an error', async () => {
  await page.locator('.editor-instance .view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('puts )\n');
  await page.keyboard.press('Control+Shift+M');
  await page.getByRole('treeitem', { name: /unexpected '\)'/ }).first().waitFor({ timeout: 90_000 });
  await page.keyboard.press('Control+Z');
});
await test('the tests of RSpec and Minitest are listed', async () => {
  await inGuest('cat > ~/ruby/Gemfile', 'source "https://rubygems.org"\ngem "rspec"\n');
  await inGuest('mkdir -p ~/ruby/spec ~/ruby/test; cat > ~/ruby/spec/string_spec.rb', SPEC);
  await inGuest('cat > ~/ruby/test/words_test.rb', TESTS);
  await page.locator('.activitybar').getByRole('tab', { name: /^Testing/ }).click({ timeout: 20_000 });
  await inTree(/words_test\.rb/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/WordsTest/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/test_case/).waitFor();
  if (await inTree(/^helper/).count()) throw new Error('a method which is not a test is there');
  await inTree(/string_spec\.rb/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/String/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/changes the case/).waitFor();
  if (await inTree(/has letters/).count()) throw new Error('an example that is only shared is there');
});
await test('they run after installing the gems', async () => {
  await inTree(/string_spec\.rb/).hover();
  await inTree(/string_spec\.rb/).getByRole('button', { name: /^Run Test/ }).click();
  await page.locator('.notifications-toasts').getByRole('button', { name: 'Install and Run' }).click({ timeout: 60_000 });
  await inTree(/changes the case.*Failed/).waitFor({ timeout: INSTALLED });
  await inTree(/a word.*Passed/).waitFor();
  await inTree(/without letters.*Failed/).click();
  await page.keyboard.press('ArrowRight');
  await inTree(/^keeps #\{number\}.*Failed/).locator('.monaco-tl-twistie.collapsible').click();
  await inTree(/keeps 1.*Passed/).waitFor();
  await inTree(/keeps 22.*Failed/).waitFor();
});
await test('the message is in the editor', async () => {
  await inTree(/changes the case/).dblclick();
  await page.locator('.editor-instance').getByText('expected: "One"').first().waitFor();
});
await test('those of Minitest run', async () => {
  await inGuest('rm ~/ruby/Gemfile*');
  await palette('Test: Run All Tests');
  await page.locator('.notifications-toasts').getByRole('button', { name: 'Install and Run' }).click({ timeout: 60_000 });
  await inTree(/test_size.*Passed/).waitFor({ timeout: 60_000 });
  await inTree(/test_case.*Failed/).waitFor();
});
await test('a file that does not load breaks its tests', async () => {
  await inGuest('cat > ~/ruby/test/words_test.rb', TESTS.replace('minitest/autorun', 'nothing'));
  await inTree(/words_test\.rb/).hover();
  await inTree(/words_test\.rb/).getByRole('button', { name: /^Run Test/ }).click();
  await inTree(/test_size.*Errored/).waitFor({ timeout: 60_000 });
});
await finish();
