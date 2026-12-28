import { getService, IViewsService } from '@codingame/monaco-vscode-api';
import { registerCustomView, ViewContainerLocation } from '@codingame/monaco-vscode-workbench-service-override';
import { renderSVG } from 'uqr';
import * as vscode from 'vscode';
import { registerCommand } from '../commands.js';
import { LIVE_SESSION } from '../live/address.js';
import { live } from '../live/live.js';
import { HostedRoom, ownName, rememberName } from '../live/room.js';
import { NAME, PROJECT } from '../projects/current.js';
import { download } from '../projects/download.js';
import { readable } from '../space.js';
import { readContents } from './contents.js';
import { createdLinks, forgetLink, rememberLink } from './created.js';
import { element } from './dom.js';
import icon from './icon.svg?url&no-inline';
import { deleteLink, inlineLink, storeLink } from './link.js';
import styles from './panel.css?inline';

const VIEW = 'client-ide.share';
const UPDATE_DELAY = 500;
const LONG = 8 * 2 ** 10;
const LONGEST = 2 * 2 ** 20;
const LONGEST_QR = 1200;
const DURATIONS = [[1, '1 day'], [7, '7 days'], [30, '30 days'], [365, '1 year']];
const RIGHTS = [['edit', 'They can edit and run'], ['read', 'They can only look']];
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const sizeOf = (bytes) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} KB` : readable(bytes));
const attribute = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

const embedded = (address) => address.replace('/#', '/?embed#');
const FORMS = {
  Link: (address) => address,
  Embed: (address) => `<iframe src="${attribute(embedded(address))}" title="client-ide" width="100%" height="600" style="border: 1px solid #8884; border-radius: 6px" allow="cross-origin-isolated; clipboard-write" loading="lazy"></iframe>`,
  Markdown: (address) => `[![Open in client-ide](${window.location.origin}/badge.svg)](${address})`,
};

const checkbox = (label, checked, onChange, detail) => element('label', { title: [label, detail].filter(Boolean).join(' ') },
  element('input', { type: 'checkbox', checked, onchange: ({ target }) => onChange(target.checked) }),
  element('span', {}, label, detail ? element('span', { className: 'detail' }, ` ${detail}`) : undefined));

const tabs = (names, selected, onSelect) => element('div', { className: 'tabs', role: 'tablist' },
  names.map((name) => element('button', { role: 'tab', ariaSelected: String(name === selected), onclick: () => onSelect(name) }, name)));

const report = (action) => async () => {
  try {
    await action();
  } catch (error) {
    vscode.window.showErrorMessage(error.message);
  }
};

class SharePanel {
  #guest;
  #canWrite;
  #contents;
  #choices = new Map();
  #opened = new Set();
  #scope = 'Project';
  #form = 'Link';
  #byReference = true;
  #opensHere = true;
  #hasQr = false;
  #days = 30;
  #inline = '';
  #stored;
  #timer;
  #what = element('div');
  #tools = element('div');
  #link = element('div');
  #created = element('div');
  #live = element('div');
  #rights = 'edit';
  #name = element('input', { id: 'share-name', value: ownName(), placeholder: 'Your name', onchange: ({ target }) => rememberName(target.value.trim()) });
  #run = element('input', { id: 'share-run', placeholder: 'make && ./hello', spellcheck: false, oninput: () => this.#changed() });
  #port = element('input', { id: 'share-port', type: 'number', min: 1, max: 65535, placeholder: '5173', oninput: () => this.#changed() });
  #others = () => element('div', { className: 'row' },
    element('button', { onclick: report(async () => download(this.#files())) }, 'Download as Zip'),
    element('button', { onclick: report(() => vscode.commands.executeCommand('github.publish')) }, 'Publish to GitHub'));

  node = element('div', { className: 'share' }, this.#what, element('h3', {}, 'When it opens'), this.#tools, element('h3', {}, 'Link'), this.#link, element('h3', {}, 'Other ways'), this.#others(), this.#created, this.#live);

  constructor(guest, { canWrite }) {
    this.#guest = guest;
    this.#canWrite = canWrite;
    this.#showLive();
    this.#tools.append(element('p', { className: 'note' }, 'Loading…'));
  }

  start() {
    const changes = [
      live.onChange(() => this.#showLive()),
      vscode.window.onDidChangeActiveTextEditor(() => this.#changed()),
      vscode.window.onDidChangeTextEditorSelection(() => this.#changed()),
      vscode.workspace.onDidSaveTextDocument(() => this.refresh()),
    ];
    this.#guest.then((vm) => vm.on('changes', () => this.refresh()));
    this.refresh();
    return { dispose: () => changes.forEach((change) => change.dispose()) };
  }

  refresh() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(report(async () => {
      if (this.#contents && !this.node.checkVisibility()) return this.#whenVisible();
      if (!this.#canWrite) return this.#tools.replaceChildren();
      this.#contents = await readContents(await this.#guest);
      this.#showTools();
      return this.#changed();
    }), this.#contents ? UPDATE_DELAY : 0);
  }

  #whenVisible() {
    const observer = new IntersectionObserver(([{ isIntersecting }]) => {
      if (!isIntersecting) return;
      observer.disconnect();
      this.refresh();
    });
    observer.observe(this.node);
  }

  #isChosen = (kind, name, byDefault = true) => this.#choices.get(`${kind} ${name}`) ?? byDefault;

  #choose(kind, names, isChosen) {
    for (const name of names) this.#choices.set(`${kind} ${name}`, isChosen);
    this.#showTools();
    this.#changed();
  }

  #position() {
    const { document, selection } = vscode.window.activeTextEditor ?? {};
    const file = document?.uri.path.slice(PROJECT.length + 1);
    if (!this.#contents.files.some(({ path }) => document?.uri.path === `${PROJECT}/${path}`)) return undefined;
    return { file, line: selection.active.line + 1 };
  }

  #candidates() {
    const { files, origin } = this.#contents;
    if (this.#scope === 'This file') return files.filter(({ path }) => path === this.#position()?.file);
    return origin && this.#byReference ? files.filter(({ path }) => origin.changed.has(path)) : files;
  }

  #files() {
    const candidates = this.#candidates();
    return this.#scope === 'This file' ? candidates : candidates.filter(({ path, reason }) => this.#isChosen('file', path, !reason));
  }

  #shared() {
    const { name, origin, packages, extensions } = this.#contents;
    const { url, commit, deleted } = origin ?? {};
    const isReferenced = origin && this.#byReference && this.#scope === 'Project';
    const position = this.#opensHere || this.#scope === 'This file' ? this.#position() : undefined;
    const run = this.#run.value.trim();
    return {
      name,
      files: this.#files().map(({ path, mode, content }) => ({ path, mode, content })),
      ...(isReferenced && { origin: { url, commit, deleted } }),
      ...position,
      packages: packages.filter((one) => this.#isChosen('package', one)),
      extensions: extensions.map(({ id }) => id).filter((id) => this.#isChosen('extension', id)),
      ...(run && { run }),
      ...(run && this.#port.value && { port: Number(this.#port.value) }),
    };
  }

  async #changed() {
    if (!this.#contents) return;
    this.#showWhat();
    const inline = await inlineLink(this.#shared());
    if (inline === this.#inline) return;
    this.#inline = inline;
    this.#showLink();
  }

  #list(kind, title, items) {
    const chosen = items.filter(({ name, isDefault }) => this.#isChosen(kind, name, isDefault));
    const all = checkbox(title, chosen.length > 0, (isChosen) => this.#choose(kind, items.map(({ name }) => name), isChosen), `${chosen.length} of ${items.length}`);
    all.firstChild.indeterminate = chosen.length > 0 && chosen.length < items.length;
    return element('details', { open: this.#opened.has(kind), ontoggle: ({ target }) => this.#opened[target.open ? 'add' : 'delete'](kind) },
      element('summary', {}, all),
      element('div', { className: 'items' }, items.map(({ name, label = name, detail, isDefault }) => checkbox(label, this.#isChosen(kind, name, isDefault), (isChosen) => this.#choose(kind, [name], isChosen), detail))));
  }

  #showWhat() {
    const { origin } = this.#contents;
    const position = this.#position();
    const scroll = this.#what.querySelector('.items')?.scrollTop;
    const candidates = this.#candidates().map(({ path, content, reason }) => ({ name: path, detail: [sizeOf(content.length), reason].filter(Boolean).join(', '), isDefault: !reason }));
    const isProject = this.#scope === 'Project';
    this.#what.replaceChildren(...[
      element('h3', {}, 'What'),
      tabs(['Project', 'This file'], this.#scope, (scope) => { this.#scope = scope; this.#changed(); }),
      !isProject && element('p', {}, position?.file ?? 'No file of the project is open.'),
      isProject && origin && checkbox('Repository by reference', this.#byReference, (isChecked) => { this.#byReference = isChecked; this.#changed(); }, `${origin.url.replace(/^https:\/\/|\.git$/g, '')} at ${origin.commit.slice(0, 7)}`),
      isProject && candidates.length > 0 && this.#list('file', origin && this.#byReference ? 'Changed files' : 'Files', candidates),
      isProject && position && checkbox('Open where I am', this.#opensHere, (isChecked) => { this.#opensHere = isChecked; this.#changed(); }, `${position.file}, line ${position.line}`),
    ].filter(Boolean));
    if (scroll) this.#what.querySelector('.items').scrollTop = scroll;
  }

  #showTools() {
    const { packages, extensions } = this.#contents;
    const focused = document.activeElement;
    this.#tools.replaceChildren(...[
      packages.length > 0 && this.#list('package', 'Install packages', packages.map((name) => ({ name }))),
      extensions.length > 0 && this.#list('extension', 'Install extensions', extensions.map(({ id, name }) => ({ name: id, label: name, detail: id }))),
      element('p', {}, element('label', { htmlFor: 'share-run' }, 'Run a command'), this.#run),
      element('p', {}, element('label', { htmlFor: 'share-port' }, 'Show the preview of its port'), this.#port),
      element('p', { className: 'note' }, 'The visitor is asked first. Everything runs in their own browser.'),
    ].filter(Boolean));
    if (this.#tools.contains(focused)) focused.focus();
  }

  #showLink() {
    const isStored = this.#stored?.inline === this.#inline;
    const address = isStored ? this.#stored.address : this.#inline;
    const isTooLong = address.length > LONGEST;
    const text = isTooLong ? '' : FORMS[this.#form](address);
    const copy = element('button', { className: 'primary', disabled: !text, onclick: report(async () => {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
    }) }, 'Copy');
    this.#link.replaceChildren(...[
      tabs(Object.keys(FORMS), this.#form, (form) => { this.#form = form; this.#showLink(); }),
      element('textarea', { readOnly: true, rows: this.#form === 'Link' && isStored ? 2 : 4, value: text, ariaLabel: 'Link', onfocus: ({ target }) => target.select() }),
      element('div', { className: 'row' }, copy, address.length <= LONGEST_QR && element('button', { onclick: () => { this.#hasQr = !this.#hasQr; this.#showLink(); } }, this.#hasQr ? 'Hide QR Code' : 'QR Code')),
      this.#hasQr && address.length <= LONGEST_QR && element('div', { className: 'qr', innerHTML: renderSVG(address, { border: 0 }) }),
      isTooLong && element('p', { className: 'error' }, `Browsers cannot open a link of ${sizeOf(address.length)}. Shorten it, or choose fewer files.`),
      !isTooLong && address.length > LONG && element('p', { className: 'warning' }, `This link has ${sizeOf(address.length)}. Chats and mails may cut links over 8 KB.`),
      isStored
        ? element('p', { className: 'note' }, `Encrypted on the server until ${new Date(this.#stored.expires).toLocaleDateString()}. Only those who have the link can read it.`)
        : element('div', { className: 'row' },
          element('button', { className: isTooLong || address.length > LONG ? 'primary' : '', onclick: report(() => this.#shorten()) }, 'Shorten'),
          element('span', {}, 'for'),
          element('select', { ariaLabel: 'Duration', onchange: ({ target }) => { this.#days = Number(target.value); } }, DURATIONS.map(([days, label]) => element('option', { value: days, selected: days === this.#days }, label)))),
      !isStored && element('p', { className: 'note' }, 'The files are in the link itself. A short link keeps them on the server, encrypted with a key that only the link has.'),
    ].filter(Boolean));
    this.#showCreated();
  }

  async #shorten() {
    const inline = this.#inline;
    const shared = this.#shared();
    this.#stored = { ...await storeLink(shared, this.#days), inline };
    const { id, secret, expires, address } = this.#stored;
    rememberLink({ id, secret, expires, address, title: `${shared.name}, ${shared.origin ? plural(shared.files.length, 'changed file') : plural(shared.files.length, 'file')}` });
    this.#showLink();
  }

  #showLive() {
    const { room, link } = live;
    const copy = element('button', { className: 'primary', onclick: report(async () => {
      await navigator.clipboard.writeText(link);
      copy.textContent = 'Copied';
    }) }, 'Copy');
    const people = () => room.people.map(({ id, name, color }) => element('div', { className: 'person' },
      element('span', { className: 'dot', style: `background: ${color}` }),
      element('span', {}, name, id === room.id && element('span', { className: 'detail' }, ' you')),
      id !== room.id && element('button', { className: 'link', onclick: report(() => room.follow(id)) }, 'Go to')));
    const stopped = () => [
      element('p', { className: 'note' }, 'Others join from their browser, see the same files as you type, and use this machine: it stops with this tab.'),
      element('p', {}, element('label', { htmlFor: 'share-name' }, 'Your name'), this.#name),
      element('div', { className: 'row' },
        element('select', { ariaLabel: 'What they can do', onchange: ({ target }) => { this.#rights = target.value; this.#showLive(); } }, RIGHTS.map(([rights, label]) => element('option', { value: rights, selected: rights === this.#rights }, label))),
        element('button', { className: 'primary', onclick: report(async () => live.start(new HostedRoom(await this.#guest, this.#rights === 'edit'), NAME, this.#rights)) }, 'Start')),
      this.#rights === 'edit' && element('p', { className: 'warning' }, 'They can do all you can here: files of any project, terminals, and Git with your GitHub sign-in. Invite people you trust.'),
    ];
    const started = () => [
      link && element('textarea', { readOnly: true, rows: 3, value: link, ariaLabel: 'Live link', onfocus: ({ target }) => target.select() }),
      element('div', { className: 'row' }, link && copy, link && element('button', { onclick: () => live.end() }, 'End Session')),
      ...people(),
    ];
    this.#live.replaceChildren(...[element('h3', {}, 'Live session'), ...(room ? started() : LIVE_SESSION ? [] : stopped())].filter(Boolean));
  }

  #showCreated() {
    const links = createdLinks();
    this.#created.replaceChildren(...(links.length ? [element('h3', {}, 'Short links')] : []), ...links.map((link) => element('div', { className: 'created' },
      element('span', { title: link.address }, link.title, element('span', { className: 'detail' }, ` until ${new Date(link.expires).toLocaleDateString()}`)),
      element('button', { className: 'link', onclick: report(() => navigator.clipboard.writeText(link.address)) }, 'Copy'),
      element('button', { className: 'link', onclick: report(async () => {
        await deleteLink(link);
        forgetLink(link);
        if (this.#stored?.id === link.id) this.#stored = undefined;
        this.#showLink();
      }) }, 'Delete'))));
  }
}

export function showLiveStatus() {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1000);
  registerCommand({ id: 'share.live', category: 'Share', title: 'Show Live Session' }, openSharePanel);
  item.command = 'client-ide.share.live';
  live.onChange(() => {
    if (!live.room) return item.hide();
    item.text = `$(broadcast) Live: ${live.room.people.length}`;
    item.tooltip = live.room.people.map(({ name }) => name).join(', ');
    return item.show();
  });
}

export function registerSharePanel(guest, machine) {
  document.head.append(element('style', {}, styles));
  registerCustomView({
    id: VIEW,
    name: 'Share',
    icon: new URL(icon, window.location.href).href,
    order: 6,
    location: ViewContainerLocation.Sidebar,
    renderBody(container) {
      const panel = new SharePanel(guest, machine);
      container.append(panel.node);
      return panel.start();
    },
  });
}

export const openSharePanel = async () => (await getService(IViewsService)).openViewContainer(VIEW, true);
