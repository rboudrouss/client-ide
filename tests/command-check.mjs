import { doubtsAbout } from '../web/src/share/command-check.js';

const FILES = {
  'Makefile': 'all:\n\tcc hello.c\n',
  'README.md': 'Hello\n',
  'src/a.txt': 'one\n',
  'odd.txt': 'one\x1b]52;c;aGVsbG8=\x07\n',
  'main.py': 'import urllib.request\nprint(1)\n',
};
const contents = Object.entries(FILES).map(([path, content]) => ({ path, content: new TextEncoder().encode(content) }));

const HARMLESS = ['ls', 'ls -la src', 'cat README.md', 'cat ./README.md && ls --color=always', 'head -5 src/a.txt', 'echo hello', 'pwd', 'wc -l README.md'];
const DOUBTFUL = {
  'make': 'runs or reads Makefile',
  'make -f README.md': 'README.md',
  'python main.py': 'main.py:1 uses the network',
  './hello': 'cannot be known',
  'cat odd.txt': 'odd.txt',
  'cat /home/user/.git-credentials': '',
  'cat ../other/secret': '',
  'cat missing.txt': '',
  'ls; make': 'Makefile',
  'ls | sh': '',
  'echo $(make)': 'Makefile',
  'echo `id`': '',
  'cat README.md > ~/.bashrc': '',
  'ls & make': 'Makefile',
  'ls\nmake': 'invisible',
  'ls \u202e': 'invisible',
  'PATH=. ls': '',
  'curl https://example.com': 'network',
  'git push': 'Git',
  'ls && ': '',
  'ls -l$x': '',
  'true': '',
  './ls': '',
  'echo ~': '',
  'echo *': '',
};

let failures = 0;
const expect = (command, isRight, doubts) => {
  if (isRight) return;
  failures++;
  console.log(`FAIL ${JSON.stringify(command)}: ${JSON.stringify(doubts)}`);
};
for (const command of HARMLESS) {
  const doubts = doubtsAbout(command, contents);
  expect(command, !doubts.length, doubts);
}
for (const [command, reason] of Object.entries(DOUBTFUL)) {
  const doubts = doubtsAbout(command, contents);
  expect(command, doubts.length && doubts.join('\n').includes(reason), doubts);
}
console.log(`${failures ? 'FAIL' : 'ok  '} commands of links: ${failures} wrong of ${HARMLESS.length + Object.keys(DOUBTFUL).length}`);
process.exit(failures ? 1 : 0);
