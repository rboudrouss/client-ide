import * as vscode from 'vscode';
import { ENVIRONMENT } from '../environment.js';
import { installPackages } from '../languages/packages.js';

const FOR_LINUX = /is compiled for Linux/;
const PACKAGES = { matplotlib: ['py3-matplotlib'], numpy: ['py3-numpy'], pandas: ['py3-pandas'], PIL: ['py3-pillow'], scipy: ['py3-scipy'], tkinter: [] };
const NAMES_FOR_PIP = { bs4: 'beautifulsoup4', cv2: 'opencv-python-headless', dateutil: 'python-dateutil', dotenv: 'python-dotenv', sklearn: 'scikit-learn', skimage: 'scikit-image', yaml: 'pyyaml' };

export const needsLinux = ({ message }) => FOR_LINUX.test(message);

export async function installModule(vm, missing) {
  const module = missing.split('.')[0];
  const title = `The module ${module} is not installed.`;
  if (await vscode.window.showInformationMessage(title, 'Install') !== 'Install') return false;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing ${module}` }, async (progress) => {
    if (module in PACKAGES) return installPackages(vm, PACKAGES[module], progress);
    const { exitCode, stderr } = await vm.exec('python', ['-m', 'pip', 'install', '--quiet', NAMES_FOR_PIP[module] ?? module], { env: ENVIRONMENT });
    if (exitCode !== 0) throw new Error(stderr.trim().split('\n').at(-1));
    return undefined;
  });
  return true;
}
