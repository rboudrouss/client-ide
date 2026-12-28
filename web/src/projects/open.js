import * as vscode from 'vscode';
import { ENVIRONMENT } from '../environment.js';
import { EXAMPLE } from '../example.js';
import { languageNamed } from '../languages/list.js';
import { listProjects, openProject } from '../storage.js';
import { addressOf, isValidName, NAME, PROJECT } from './current.js';
import { parseRepository, readLink, SHARED } from './links.js';

const ORIGINS = 'client-ide.origins';
const readOrigins = () => JSON.parse(localStorage.getItem(ORIGINS) ?? '{}');

async function nameFor({ name, url, ref }) {
  const origins = readOrigins();
  const origin = ref ? `${url}@${ref}` : url;
  const taken = new Set(await listProjects());
  const known = [...taken].find((project) => origins[project] === origin);
  if (known) return known;
  let free = name;
  for (let count = 2; taken.has(free); count++) free = `${name}-${count}`;
  localStorage.setItem(ORIGINS, JSON.stringify({ ...origins, [free]: origin }));
  return free;
}

export const addressOfRepository = async (repository) => {
  const { url, ref } = repository;
  const address = new URL(addressOf(await nameFor(repository)), window.location.origin);
  address.searchParams.set('clone', url);
  if (ref) address.searchParams.set('ref', ref);
  return address.href;
};

const projectFor = ({ name }) => name.toLowerCase().replace('#', '-sharp').replace(/[^\w.@+-]+/g, '-');

export async function followLink() {
  const shared = await readLink(window.location.hash);
  if (shared) {
    const { fs, isNew, markChanged, flush } = await openProject(shared.name);
    if (isNew) {
      for (const { path, mode, content } of shared.files) writeInto(fs, `/${path}`, content, mode);
      for (const name of fs.list('/')) markChanged(`/${name}`);
      await flush();
    }
    return leaveFor(addressOf(shared.name));
  }
  const parameters = new URLSearchParams(window.location.search);
  const language = !parameters.has('project') && languageNamed(parameters.get('language'));
  if (language) return leaveFor(`${addressOf(projectFor(language))}&language=${encodeURIComponent(language.name)}`);
  const requested = parameters.get('open');
  const repository = requested && parseRepository(requested);
  return repository && leaveFor(await addressOfRepository(repository));
}

function writeInto(fs, path, content, mode) {
  fs.mkdirp(path.slice(0, path.lastIndexOf('/')) || '/');
  fs.writeFile(path, content, { mode });
}

function leaveFor(address) {
  window.location.replace(address);
  return new Promise(() => {});
}

export const isFromElsewhere = () => NAME in readOrigins() || NAME.startsWith(SHARED);
export const openCurrentProject = () => openProject(NAME, NAME === 'project' ? EXAMPLE : undefined);

export async function cloneIfAsked(guest, { isNew }) {
  const parameters = new URLSearchParams(window.location.search);
  const [url, ref] = [parameters.get('clone'), parameters.get('ref')];
  window.history.replaceState(undefined, '', addressOf(NAME));
  if (!url || !isNew || !isValidName(NAME)) return;
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Cloning ${url}` }, async (progress) => {
    const vm = await guest;
    const args = ['clone', '--progress', '--depth', '1', ...(ref ? ['--branch', ref] : []), '--', url, '.'];
    const { stderr, ended } = await vm.spawn('git', args, { pty: false, cwd: PROJECT, env: { ...ENVIRONMENT, GIT_TERMINAL_PROMPT: '0' } });
    let output = '';
    await stderr.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({
      write(text) {
        output += text;
        progress.report({ message: output.trimEnd().split(/[\r\n]/).at(-1) });
      },
    }));
    const { code } = await ended;
    if (code !== 0) throw new Error(output.trim().split('\n').at(-1));
  }).catch((error) => vscode.window.showErrorMessage(`Cloning ${url} failed: ${error.message}`));
}
