import { commandFor, programOf } from '../web/src/run/programs.js';

const FILES = {
  Makefile: 'hello: hello.c\n',
  'dune-project': '', dune: '', 'bin/dune': '',
  'crate/Cargo.toml': '', 'crate/src/main.rs': '',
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
  ['game/main.lua', 'function love.draw() end', 'love game', 'love'],
  ['hello.lua', '', 'lua5.4 hello.lua', 'lua5.4'],
  ['hello.ha', '', 'LD=/usr/bin/ld hare run hello.ha', 'hare'],
  ['hello.v', 'Theorem a : True.', 'rocq compile hello.v', 'rocq'],
  ['hello.v', 'module hello;', 'iverilog -g2012 -o hello.vvp hello.v && vvp hello.vvp', 'iverilog'],
];

let failures = 0;
for (const [file, text, command, program] of EXPECTED) {
  const found = await commandFor(file, text, readFile);
  if (found === command && programOf(found) === program) continue;
  failures++;
  console.log(`FAIL ${file}: ${found}, ${programOf(found)}`);
}
console.log(`${failures ? 'FAIL' : 'ok  '} commands that run files: ${failures} wrong of ${EXPECTED.length}`);
process.exit(failures ? 1 : 0);
