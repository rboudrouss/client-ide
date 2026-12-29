import * as vscode from 'vscode';
import { ENVIRONMENT } from '../environment.js';
import { languageNamed } from '../languages/toolkits.js';
import { LIVE_SESSION } from '../live/address.js';
import { readLink } from '../share/link.js';
import { SHARED, storeOpened } from '../share/opened.js';
import { listProjects } from '../storage.js';
import { addressOf, IS_EMBEDDED, isValidName, NAME, PROJECT } from './current.js';
import { parseRepository } from './links.js';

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

let brokenLink;
export const reportBrokenLink = () => brokenLink && vscode.window.showErrorMessage(`The link could not be opened: ${brokenLink}`);

export async function followLink() {
  if (LIVE_SESSION) return undefined;
  try {
    const shared = await readLink(window.location.hash);
    if (shared) return leaveFor(addressOf(await storeOpened(shared)));
  } catch (error) {
    window.history.replaceState(undefined, '', addressOf(NAME));
    brokenLink = error.message;
  }
  const parameters = new URLSearchParams(window.location.search);
  const language = !parameters.has('project') && languageNamed(parameters.get('language'));
  if (language) return leaveFor(`${addressOf(projectFor(language))}&language=${encodeURIComponent(language.name)}`);
  const requested = parameters.get('open');
  const repository = requested && parseRepository(requested);
  return repository && leaveFor(await addressOfRepository(repository));
}

function leaveFor(address) {
  window.location.replace(address);
  return new Promise(() => {});
}

export function isForSomething() {
  const parameters = new URLSearchParams(window.location.search);
  return IS_EMBEDDED || isFromElsewhere() || ['language', 'clone'].some((name) => parameters.has(name));
}

export const isFromElsewhere = () => NAME in readOrigins() || NAME.startsWith(SHARED);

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
