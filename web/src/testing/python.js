import source from './python.py?raw';
import { linesOf } from '../lines.js';
import { stepsOf } from './path.js';
import { projectEnvironment } from '../projects/environment.js';
import { PROJECT } from '../projects/current.js';
import { proposeModules } from '../python/modules.js';
import { commandFor, programOf } from '../run/programs.js';
import { readProjectFile } from '../projects/files.js';

const pythonFor = async (file) => programOf(await commandFor(file, '', readProjectFile));

export const PYTHON_TESTS = {
  language: 'python',
  files: '**/{test_*,*_test,tests}.py',

  pathOf(id) {
    const [name] = id.split('[', 1);
    const path = stepsOf(name);
    return id === name ? path : [...path, id];
  },

  install: (vm, modules, python) => proposeModules(vm, modules, { python, action: 'Install and Run' }),

  async discover(vm, files) {
    const { stdout } = await vm.exec(await pythonFor(files[0]), ['-P', '-c', source, 'discover', ...files], { cwd: PROJECT, env: projectEnvironment() });
    return stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  },

  async run(vm, tests, { onMessage, onOutput, signal }) {
    const command = tests.every(({ isCase }) => isCase) ? 'run-cases' : 'run';
    const python = await pythonFor(tests[0].id.split('::')[0]);
    const process = await vm.spawn(python, ['-P', '-c', source, command, ...tests.map(({ id }) => id)], { pty: false, cwd: PROJECT, env: projectEnvironment() });
    const stop = () => process.kill('SIGINT');
    signal.addEventListener('abort', stop);
    const print = async () => {
      for await (const text of process.stderr.pipeThrough(new TextDecoderStream())) onOutput(text);
    };
    const report = async () => {
      for await (const line of linesOf(process.stdout)) onMessage(JSON.parse(line));
    };
    await Promise.all([print(), report()]);
    signal.removeEventListener('abort', stop);
    return python;
  },
};
