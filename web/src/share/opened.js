import * as vscode from 'vscode';
import { ENVIRONMENT } from '../environment.js';
import { installPackages } from '../languages/packages.js';
import { IS_EMBEDDED, NAME, PROJECT } from '../projects/current.js';
import { openPort } from '../ports/ports.js';
import { openProject } from '../project-store.js';
import { openDatabase, settled, STORE } from '../storage.js';
import { secrets } from '../secrets.js';
import { doubtsAbout } from './command-check.js';

const DATABASE = 'client-ide-opened-links';
export const SHARED = 'shared-';

const isInside = ({ path }) => path && !path.startsWith('/') && path.split('/').every((part) => part && part !== '.' && part !== '..');
const isPackage = (name) => /^\w[\w.+-]*$/.test(name);
const isRepository = ({ url, commit }) => /^https:\/\/\S+$/.test(url) && /^[0-9a-f]{40,64}$/.test(commit);
const isExtension = (id) => /^\w[\w-]*\.\w[\w-]*$/.test(id);
const settings = async (mode, action) => {
  const database = await openDatabase(DATABASE);
  const result = await settled(action(database.transaction(STORE, mode).objectStore(STORE)));
  database.close();
  return result;
};

export async function storeOpened({ digest, name = '', files, origin, ...rest }) {
  if (origin && !isRepository(origin)) throw new Error('This link has a wrong repository.');
  const project = `${SHARED}${name.replace(/^shared-/, '').replace(/-[0-9a-f]{8}$/, '').replace(/[^\w.+-]+/g, '-').slice(0, 40)}-${digest}`.replace('--', '-');
  const { fs, isNew, markChanged, flush } = await openProject(project);
  if (!isNew) return project;
  const wanted = files.filter(isInside);
  await settings('readwrite', (store) => store.put({ file: wanted[0]?.path, ...rest, origin, changed: origin ? wanted : [] }, project));
  if (origin) return project;
  for (const { path, mode, content } of wanted) {
    fs.mkdirp(`/${path}`.slice(0, path.lastIndexOf('/') + 1) || '/');
    fs.writeFile(`/${path}`, content, { mode });
  }
  for (const entry of fs.list('/')) markChanged(`/${entry}`, true);
  await flush();
  return project;
}

async function restoreRepository(vm, { url, commit, deleted }, changed) {
  const git = async (...args) => {
    const { exitCode, stderr } = await vm.exec('git', args, { cwd: PROJECT, env: { ...ENVIRONMENT, GIT_TERMINAL_PROMPT: '0' } });
    if (exitCode !== 0) throw new Error(stderr.trim().split('\n').at(-1));
  };
  await git('init', '--quiet');
  await git('remote', 'add', 'origin', url);
  await git('fetch', '--quiet', '--depth', '1', 'origin', commit);
  await git('checkout', '--quiet', 'FETCH_HEAD');
  for (const path of deleted.filter((path) => isInside({ path }))) await vm.files.remove(`${PROJECT}/${path}`);
  for (const { path, mode, content } of changed) {
    const target = `${PROJECT}/${path}`;
    await vscode.workspace.fs.writeFile(vscode.Uri.file(target), content);
    if (mode & 0o100) await vm.exec('chmod', ['+x', target]);
  }
}

const listed = (title, names) => (names.length ? [`${title}: ${names.join(', ')}`] : []);

async function setUp(vm, { packages, extensions }) {
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Preparing the project' }, async (progress) => {
    if (packages.length) await installPackages(vm, packages, progress);
    for (const extension of extensions) {
      progress.report({ message: extension });
      await vscode.commands.executeCommand('workbench.extensions.installExtension', extension);
    }
  });
}

async function runCommand(vm, { run, port }) {
  const terminal = vscode.window.activeTerminal ?? vscode.window.createTerminal();
  terminal.show(true);
  terminal.sendText(run);
  if (port) await openPort(vm, port);
}

async function untilTrusted() {
  if (!vscode.workspace.isTrusted) await new Promise((resolve) => { vscode.workspace.onDidGrantWorkspaceTrust(resolve); });
}

const KEYS = 'cd && ls -d .git-credentials .config/gh/hosts.yml .netrc .ssh/id_* 2>/dev/null | head -1';

const GITHUB_SIGN_IN = 'github.auth';

async function hasGitHubSignIn() {
  const key = (await secrets.keys()).find((name) => name.includes(GITHUB_SIGN_IN));
  const value = key && await secrets.get(key);
  return Boolean(value) && value !== '[]';
}

async function isSignedIn(vm) {
  const [hasAccount, { stdout }] = await Promise.all([hasGitHubSignIn(), vm.exec('sh', ['-c', KEYS], { env: ENVIRONMENT })]);
  return hasAccount || stdout !== '';
}

const isAccepted = (detail) => vscode.window.showInformationMessage('Set up this project?', { modal: true, detail: `Its link asks for this:\n\n${detail.join('\n')}` }, 'Set Up');

async function isCommandAccepted(run, doubts) {
  const detail = `${run}\n\nIt comes from the link, and you are signed in to GitHub: a program can use your sign-in to read your private repositories and change them.\n\n${doubts.join('\n')}`;
  const [copy, accept, refuse] = [{ title: 'Copy Command' }, { title: 'Run Anyway' }, { title: "Don't Run", isCloseAffordance: true }];
  const answer = await vscode.window.showWarningMessage('Run this command?', { modal: true, detail }, copy, accept, refuse);
  if (answer === copy) await vscode.env.clipboard.writeText(run);
  return answer === accept;
}

async function showFile(file, line) {
  const start = new vscode.Position(line - 1, 0);
  await vscode.window.showTextDocument(vscode.Uri.file(`${PROJECT}/${file}`), { preview: false, selection: new vscode.Range(start, start) });
}

async function prepare(vm, { packages, extensions, run, port }) {
  await untilTrusted();
  const doubts = run && await isSignedIn(vm) ? doubtsAbout(run, await vm.projectFiles(['.git'])) : [];
  const detail = [...listed('Packages', packages), ...listed('Extensions', extensions), ...(run && !doubts.length ? [`Command: ${run}`] : [])];
  if (detail.length && !IS_EMBEDDED && !await isAccepted(detail)) return;
  await setUp(vm, { packages, extensions });
  if (run && (!doubts.length || await isCommandAccepted(run, doubts))) await runCommand(vm, { run, port });
}

export async function finishOpening(guest) {
  if (!NAME.startsWith(SHARED)) return;
  const opened = await settings('readonly', (store) => store.get(NAME));
  if (!opened) return;
  const vm = await guest;
  const { origin, changed, file, line = 1, port } = opened;
  const run = typeof opened.run === 'string' ? opened.run.trim() : '';
  if (origin) {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Fetching ${origin.url}` }, () => restoreRepository(vm, origin, changed));
  }
  if (file && isInside({ path: file })) await showFile(file, line).catch(console.warn);
  const [packages, extensions] = [(opened.packages ?? []).filter(isPackage), (opened.extensions ?? []).filter(isExtension)];
  await settings('readwrite', (store) => store.put({ packages, extensions, run, port }, NAME));
  if (packages.length || extensions.length || run) await prepare(vm, { packages, extensions, run, port });
  await settings('readwrite', (store) => store.delete(NAME));
}
