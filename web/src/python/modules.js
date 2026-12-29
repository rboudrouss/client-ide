import * as vscode from 'vscode';
import { ENVIRONMENT } from '../environment.js';
import { installPackages, runWithProgress } from '../languages/packages.js';
import { PROJECT } from '../projects/current.js';
import { readProjectFile } from '../projects/files.js';
import { commandFor, programOf } from '../run/programs.js';

const PYTHON = 'python';
const SYSTEM_PYTHONS = [PYTHON, '/usr/bin/python3'];
const FOR_LINUX = /is compiled for Linux/;
const PACKAGES = { matplotlib: ['py3-matplotlib'], numpy: ['py3-numpy'], pandas: ['py3-pandas'], PIL: ['py3-pillow'], scipy: ['py3-scipy'], tkinter: [] };
const NAMES_FOR_PIP = {
  attr: 'attrs', bs4: 'beautifulsoup4', Crypto: 'pycryptodome', cv2: 'opencv-python-headless', dateutil: 'python-dateutil', docx: 'python-docx', dotenv: 'python-dotenv', fastapi_cli: 'fastapi[standard]', fitz: 'pymupdf', git: 'gitpython',
  jwt: 'pyjwt', magic: 'python-magic', OpenGL: 'pyopengl', PIL: 'pillow', pptx: 'python-pptx', serial: 'pyserial', skimage: 'scikit-image', sklearn: 'scikit-learn', slugify: 'python-slugify', usb: 'pyusb', yaml: 'pyyaml', zmq: 'pyzmq',
};
const REQUIREMENTS = 'requirements.txt';
const UNRESOLVED = /^Import "(\w+)[^"]*" could not be resolved/;
const ALWAYS_IMPORTED = /^(?:from|import)\s+([A-Za-z_]\w*)/gm;
const FIND_MISSING = `
import importlib.util, sys
sys.path.insert(0, sys.argv[1])
print(*(name for name in sys.argv[2:] if name not in sys.modules and not importlib.util.find_spec(name)))`;

const installed = new vscode.EventEmitter();
export const onDidInstallModules = installed.event;

export const needsLinux = ({ message }) => FOR_LINUX.test(message);

const distributionOf = (module) => NAMES_FOR_PIP[module] ?? module;
const normalized = (name) => name.toLowerCase().replaceAll(/[-_.]+/g, '-');

async function argumentsForPip(modules) {
  const requirements = await readProjectFile(REQUIREMENTS).catch(() => '');
  const required = new Set(requirements.split('\n').map((line) => normalized(/^\s*([\w.-]*)/.exec(line)[1])));
  const names = [...new Set(modules.map(distributionOf))];
  return names.every((name) => required.has(normalized(name))) ? ['-r', REQUIREMENTS] : names;
}

export async function missingModules(vm, python, directory, text, started) {
  const names = new Set([...text.matchAll(ALWAYS_IMPORTED)].map(([, name]) => name));
  if (started) names.add(started);
  if (!names.size) return [];
  const { stdout } = await vm.exec(python, ['-P', '-c', FIND_MISSING, directory, ...names], { cwd: PROJECT, env: ENVIRONMENT });
  return stdout.split(/\s+/).filter(Boolean);
}

export async function installModules(vm, modules, python = PYTHON) {
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing ${modules.join(', ')}` }, async (progress) => {
    const isPackaged = (module) => SYSTEM_PYTHONS.includes(python) && module in PACKAGES;
    await installPackages(vm, modules.filter(isPackaged).flatMap((module) => PACKAGES[module]), progress);
    const others = modules.filter((module) => !isPackaged(module));
    if (others.length) await runWithProgress(vm, [python, '-m', 'pip', 'install', ...await argumentsForPip(others)], { cwd: PROJECT, env: ENVIRONMENT }, progress);
  });
  installed.fire();
}

export async function proposeModules(vm, modules, { python, action = 'Install' } = {}) {
  const title = modules.length === 1 ? `The module ${modules[0]} is not installed.` : `The modules ${modules.join(', ')} are not installed.`;
  if (await vscode.window.showInformationMessage(title, action) !== action) return false;
  await installModules(vm, modules, python);
  return true;
}

export function proposeModulesInEditor(guest) {
  const command = 'client-ide.python.install';
  vscode.commands.registerCommand(command, async (module, { path }) => {
    try {
      const python = path.startsWith(`${PROJECT}/`) ? programOf(await commandFor(path.slice(PROJECT.length + 1), '', readProjectFile)) : PYTHON;
      await installModules(await guest, [module], python);
    } catch (error) {
      vscode.window.showErrorMessage(error.message);
    }
  });
  vscode.languages.registerCodeActionsProvider({ language: 'python' }, {
    provideCodeActions: ({ uri }, range, { diagnostics }) => diagnostics.flatMap((diagnostic) => {
      const [, module] = UNRESOLVED.exec(diagnostic.message) ?? [];
      if (!module) return [];
      const title = `Install ${distributionOf(module)}`;
      return Object.assign(new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix), { command: { command, title, arguments: [module, uri] }, diagnostics: [diagnostic], isPreferred: true });
    }),
  }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] });
}
