import { getService, ILanguageService, IModelService } from '@codingame/monaco-vscode-api';
import { getIconClasses } from '@codingame/monaco-vscode-api/vscode/vs/editor/common/services/getIconClasses';
import { FileKind } from '@codingame/monaco-vscode-api/vscode/vs/platform/files/common/files';
import * as vscode from 'vscode';
import { canOpenFolders } from '../folder/folder.js';
import { addLanguage } from '../languages/commands.js';
import { FRAMEWORKS } from '../languages/frameworks.js';
import { LANGUAGES } from '../languages/list.js';
import { TOOLKITS } from '../languages/toolkits.js';
import { addressOf, NAME, PROJECT } from '../projects/current.js';
import { element } from '../share/dom.js';
import { listProjects } from '../storage.js';
import styles from './welcome.css?inline';

document.head.append(element('style', {}, styles));

const MOST_PROJECTS = 6;
const FIRST = ['Python', 'Jupyter', 'JavaScript', 'TypeScript', 'HTML', 'C', 'C++', 'Go', 'OCaml', 'Rust', 'Java'];
const rankOf = ({ name }) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);
const LANGUAGES_BY_RANK = LANGUAGES.toSorted((one, other) => rankOf(one) - rankOf(other));

const reported = (action) => () => action().catch(({ message }) => vscode.window.showErrorMessage(message));
const link = (icon, text, action) => element('button', { className: 'link', onclick: reported(async () => action()) },
  element('span', { className: `codicon codicon-${icon}` }), element('span', {}, text));
const command = (icon, text, id) => link(icon, text, () => vscode.commands.executeCommand(`client-ide.${id}`));

async function cardsOf(guest, languages) {
  const [models, names] = await Promise.all([getService(IModelService), getService(ILanguageService)]);
  return languages.map((language) => element('button', {
    className: ['card', ...getIconClasses(models, names, vscode.Uri.file(`${PROJECT}/${language.file}`), FileKind.FILE)].join(' '),
    title: language.isReady ? `Open an example in ${language.name}` : `Install ${language.name} and open an example`,
    onclick: reported(() => addLanguage(guest, language)),
  }, element('span', {}, language.name)));
}

async function recentProjects() {
  const others = (await listProjects()).filter((name) => name !== NAME).slice(0, MOST_PROJECTS);
  if (!others.length) return element('p', {}, 'Projects stay in this browser. The others will be here.');
  return others.map((name) => link('folder', name, () => window.location.assign(addressOf(name))));
}

export async function createWelcome(guest) {
  const cards = await cardsOf(guest, LANGUAGES_BY_RANK);
  const none = element('p', { className: 'none', hidden: true }, 'No such language here. Its tools may be a package of Alpine: ', element('code', {}, 'apk search'), '.');
  const filter = ({ target }) => {
    const wanted = target.value.trim().toLowerCase();
    LANGUAGES_BY_RANK.forEach(({ name }, i) => { cards[i].hidden = !name.toLowerCase().includes(wanted); });
    none.hidden = cards.some(({ hidden }) => !hidden);
  };
  const choose = ({ key }) => key === 'Enter' && cards.find(({ hidden }) => !hidden)?.click();
  return element('div', { className: 'welcome show-file-icons' }, element('div', {},
    element('h1', {}, 'client-ide'),
    element('p', {}, 'VS Code and a Linux, in this page. Nothing is compiled or run by a server.'),
    element('div', { className: 'columns' },
      element('div', {}, element('h2', {}, 'Start'),
        command('new-folder', 'New Project...', 'project.new'),
        ...(canOpenFolders ? [command('folder-opened', 'Open Folder of This Computer...', 'project.folder')] : []),
        command('repo-clone', 'Open Git Repository...', 'project.clone'),
        command('file-zip', 'Import Archive...', 'project.import'),
        command('share', 'Share This Project...', 'project.share')),
      element('div', {}, element('h2', {}, 'Other projects'), await recentProjects())),
    element('div', { className: 'heading' }, element('h2', {}, 'Languages'),
      element('input', { type: 'search', placeholder: `Search ${LANGUAGES.length} languages`, ariaLabel: 'Search a language', oninput: filter, onkeydown: choose })),
    element('div', { className: 'cards' }, cards), none,
    element('h2', {}, 'Web applications'),
    element('div', { className: 'cards' }, await cardsOf(guest, FRAMEWORKS)),
    element('h2', {}, 'Programs with a window'),
    element('div', { className: 'cards' }, await cardsOf(guest, TOOLKITS))));
}
