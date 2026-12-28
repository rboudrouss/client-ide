import * as vscode from 'vscode';
import { ENVIRONMENT, HOME, OPENGL_DRIVER } from '../environment.js';
import { NAME } from '../projects/current.js';
import { addToEnvironment, projectEnvironment } from '../projects/environment.js';
import { fingerprint } from './fingerprint.js';
import loadScript from './load.sh?raw';
import { NixLog } from './log.js';

const DIRECTORY = `${HOME}/.local/state/client-ide/nix/${NAME}`;
const STATE = `${DIRECTORY}/state.json`;
const SCRIPT = 'CLIENT_IDE_DEV_SHELL';
const IGNORED = /^(?:_|HOME|IN_NIX_SHELL_PROMPT|NIX_BUILD_TOP|OLDPWD|PWD|SHLVL|TEMP|TEMPDIR|TERM|TMP|TMPDIR)$/;

const variablesIn = (output) => Object.fromEntries(output.split('\0').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
const addedIn = (variables) => Object.fromEntries(Object.entries(variables).filter(([name, value]) => !IGNORED.test(name) && ENVIRONMENT[name] !== value));

export class DevShell {
  #machine;
  #fingerprint;
  #change = new vscode.EventEmitter();
  onDidChange = this.#change.event;
  log = new NixLog();
  name;
  state = 'none';

  constructor(machine) {
    this.#machine = machine;
  }

  #become(state) {
    this.state = state;
    this.#change.fire(state);
  }

  async restore() {
    const saved = await this.#machine.files.read(STATE).catch(() => undefined);
    if (!saved) return;
    const { name, fingerprint: known, environment } = JSON.parse(new TextDecoder().decode(saved));
    this.name = name;
    this.#fingerprint = known;
    this.#use(environment);
    this.#become('loaded');
    await this.check();
  }

  #use(environment) {
    addToEnvironment(environment && { ...environment, [SCRIPT]: `${DIRECTORY}/shell.sh` });
  }

  async check() {
    if (!['loaded', 'outdated'].includes(this.state)) return;
    const isCurrent = await fingerprint(this.#machine.files) === this.#fingerprint;
    if (isCurrent !== (this.state === 'loaded')) this.#become(isCurrent ? 'loaded' : 'outdated');
  }

  async load(name = this.name ?? 'default', progress, token) {
    const previous = this.state;
    this.#become('loading');
    try {
      const output = await this.log.run(this.#machine, ['sh', '-c', loadScript, 'load', DIRECTORY, name], { progress, token, env: { OPENGL_DRIVER } });
      const environment = addedIn(variablesIn(output));
      this.#fingerprint = await fingerprint(this.#machine.files);
      await this.#machine.files.write(STATE, new TextEncoder().encode(JSON.stringify({ name, fingerprint: this.#fingerprint, environment })));
      this.name = name;
      this.#use(environment);
      this.#become('loaded');
    } catch (error) {
      this.#become(previous);
      throw error;
    }
  }

  async leave() {
    await this.#machine.exec('rm', ['-rf', DIRECTORY], { env: projectEnvironment() });
    this.name = undefined;
    this.#use();
    this.#become('none');
  }
}
