import { commandFor, programOf } from '../web/src/run/programs.js';

const FILES = {
  Makefile: 'hello: hello.c\n',
  'dune-project': '', dune: '', 'bin/dune': '',
  'crate/Cargo.toml': '', 'crate/src/main.rs': '',
  'react/package.json': '{ "scripts": { "dev": "vite" }, "dependencies": { "react": "19" } }',
  'installed/package.json': '{ "scripts": { "start": "vite" }, "dependencies": { "vue": "3" } }', 'installed/node_modules/.modules.yaml': '',
  'bare/package.json': '{ "type": "module" }',
  'blog/composer.json': '', 'blog/artisan': '', 'blog/vendor/autoload.php': '', 'slim/composer.json': '',
  'site/Gemfile': '', 'rails/Gemfile': '', 'rails/bin/rails': '',
  'module/go.mod': '', 'environment/.venv/pyvenv.cfg': '',
};
const readFile = async (path) => FILES[path] ?? Promise.reject(new Error(path));

const EXPECTED = [
  ['hello.c', '', 'make hello && ./hello', 'make'],
  ['other.c', '#include <math.h>\n', 'cc other.c -o other -lm && ./other', 'cc'],
  ['src/a b.cpp', '#include <raylib.h>\n', "c++ 'src/a b.cpp' -o 'src/a b' -lraylib -lm && 'src/a b'", 'c++'],
  ['hello.ml', '', 'dune exec ./hello.exe', 'dune'],
  ['bin/main.ml', '', 'dune exec bin/main.exe', 'dune'],
  ['lib/script.ml', '', 'ocaml lib/script.ml', 'ocaml'],
  ['crate/src/main.rs', '', '(cd crate && cargo run)', 'cargo'],
  ['alone.rs', '', 'rustc alone.rs -o alone && ./alone', 'rustc'],
  ['module/cmd/main.go', '', '(cd module/cmd && go run .)', 'go'],
  ['hello.go', '', 'go run hello.go', 'go'],
  ['environment/a.py', '', 'environment/.venv/bin/python environment/a.py', 'environment/.venv/bin/python'],
  ['hello.PY', '', 'python hello.PY', 'python'],
  ['main.py', 'from fastapi import FastAPI\napp = FastAPI()\n', 'python -m fastapi dev main.py', 'python'],
  ['main.py', 'import uvicorn\napp = FastAPI()\nuvicorn.run(app)', 'python main.py', 'python'],
  ['environment/app.py', 'app = Flask(__name__)\n', 'environment/.venv/bin/python -m flask --app environment/app.py run --debug', 'environment/.venv/bin/python'],
  ['app.py', 'app = Flask(__name__)\napp.run()\n', 'python app.py', 'python'],
  ['site/manage.py', '', 'python site/manage.py runserver', 'python'],
  ['test_a.py', 'def test_b(): pass\n', 'python -m pytest test_a.py', 'python'],
  ['test_a.py', 'import unittest\nclass TestA(unittest.TestCase):\n  def test_b(self): pass\n', 'python -m unittest test_a.py', 'python'],
  ['react/src/App.jsx', '', '(cd react && npm install && npm run dev)', 'npm'],
  ['react/src/main.js', "import App from './App.vue';", '(cd react && npm install && npm run dev)', 'npm'],
  ['react/server.js', "import express from 'express';", '(cd react && npm install) && node react/server.js', 'npm'],
  ['installed/App.vue', '', '(cd installed && npm run start)', 'npm'],
  ['installed/server.ts', '', 'node installed/server.ts', 'node'],
  ['bare/main.js', 'document.title', 'node bare/main.js', 'node'],
  ['hello.js', '', 'node hello.js', 'node'],
  ['game/main.lua', 'function love.draw() end', 'love game', 'love'],
  ['hello.lua', '', 'lua5.4 hello.lua', 'lua5.4'],
  ['hello.php', '<?php echo 1;', 'php85 hello.php', 'php85'],
  ['form.php', '<?php echo $_POST["a"];', 'php85 -S localhost:8000 form.php', 'php85'],
  ['site/index.php', '', 'php85 -S localhost:8000 -t site', 'php85'],
  ['slim/public/index.php', '', '(cd slim && composer install && php85 -S localhost:8000 -t public)', 'composer'],
  ['slim/tests/ATest.php', 'class ATest extends TestCase {}', '(cd slim && composer install && php85 vendor/bin/phpunit tests/ATest.php)', 'composer'],
  ['blog/routes/web.php', '', '(cd blog && php85 artisan serve)', 'php85'],
  ['hello.rb', 'puts 1', 'ruby hello.rb', 'ruby'],
  ['test/test_a.rb', 'class ATest < Minitest::Test', 'ruby -Ilib -Itest test/test_a.rb', 'ruby'],
  ['site/app.rb', 'require "sinatra"', '(cd site && (bundle check > /dev/null || bundle install) && bundle exec ruby app.rb)', 'bundle'],
  ['site/config.ru', 'run Site', '(cd site && (bundle check > /dev/null || bundle install) && bundle exec rackup config.ru)', 'bundle'],
  ['site/spec/a_spec.rb', '', '(cd site && (bundle check > /dev/null || bundle install) && bundle exec rspec spec/a_spec.rb)', 'bundle'],
  ['rails/config/routes.rb', '', '(cd rails && (bundle check > /dev/null || bundle install) && bin/rails server)', 'bundle'],
  ['rails/test/models/a_test.rb', 'class ATest < ActiveSupport::TestCase', '(cd rails && (bundle check > /dev/null || bundle install) && bin/rails test test/models/a_test.rb)', 'bundle'],
  ['blog/tests/ATest.php', 'class ATest extends TestCase {}', '(cd blog && php85 artisan test tests/ATest.php)', 'php85'],
  ['hello.ha', '', 'LD=/usr/bin/ld hare run hello.ha', 'hare'],
  ['hello.v', 'Theorem a : True.', 'rocq compile hello.v', 'rocq'],
  ['hello.v', 'module hello;', 'iverilog -g2012 -o hello.vvp hello.v && vvp hello.vvp', 'iverilog'],
];

const TO_WEBASSEMBLY = [
  ['hello.c', '', 'make CC=wasm-cc CXX=wasm-c++ hello && ./hello', 'make'],
  ['other.cpp', '#include <cmath>\n', 'wasm-c++ other.cpp -o other -lm && ./other', 'wasm-c++'],
  ['game.c', '#include <raylib.h>\n', 'cc game.c -o game -lraylib -lm && ./game', 'cc'],
  ['alone.rs', '', 'rustc alone.rs -o alone && ./alone', 'rustc'],
].map((expected) => [...expected, { toWebAssembly: true }]);

let failures = 0;
for (const [file, text, command, program, options] of [...EXPECTED, ...TO_WEBASSEMBLY]) {
  const found = await commandFor(file, text, readFile, options);
  if (found === command && programOf(found) === program) continue;
  failures++;
  console.log(`FAIL ${file}: ${found}, ${programOf(found)}`);
}
if (await commandFor('alone.tsx', '', readFile) !== undefined) failures++;
console.log(`${failures ? 'FAIL' : 'ok  '} commands that run files: ${failures} wrong of ${EXPECTED.length + TO_WEBASSEMBLY.length}`);
process.exit(failures ? 1 : 0);
