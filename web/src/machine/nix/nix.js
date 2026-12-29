import { answerFromBrowser } from '../../network/fetch.js';
import { answerFromCache, isFromCache } from './cache.js';
import { mountCache } from './cache-files.js';
import { inputsAt, isNewest, lockInputs, otherInputs } from './lock.js';
import { flakeRegistry, REGISTRY } from './registry.js';
import { NixSources } from './sources.js';

const HOST = 'nix.client-ide.internal';
const ARCHIVE = /^https:\/\/(?:github\.com\/([^/]+)\/(nixpkgs)\/archive|api\.github\.com\/repos\/([^/]+)\/(nixpkgs)\/tarball)\/([0-9a-f]{40})(?:\.tar\.gz)?$/;
const TOKEN = /client-ide-([0-9a-f-]+)/;
const PIN = '/usr/bin/nix registry add nixpkgs "path:$1"';
const REPORT_DELAY = 500;

const inMegabytes = (bytes) => `${Math.round(bytes / 1e6)} MB`;
const never = new Promise(() => {});

class Run {
  #directory;
  #output;
  #updating;
  isHandled = false;

  constructor(directory, updating) {
    this.#directory = directory;
    this.#updating = updating;
    this.answer = new ReadableStream({
      start: (controller) => {
        const encoder = new TextEncoder();
        this.#output = { say: (line) => controller.enqueue(encoder.encode(`${line}\n`)), end: () => controller.close() };
      },
    });
  }

  start() {
    this.#output.say('ready');
  }

  async prepare(vm, sources, { owner, repo, rev }) {
    const { say, end } = this.#output;
    say('stop');
    try {
      let last = 0;
      const report = (received) => {
        if (performance.now() - last < REPORT_DELAY) return;
        last = performance.now();
        say(`${repo} ${rev.slice(0, 7)}: ${inMegabytes(received)}`);
      };
      say(`Downloading ${owner}/${repo} ${rev.slice(0, 7)}`);
      const download = async () => {
        const response = await answerFromBrowser({ method: 'GET', url: `https://codeload.github.com/${owner}/${repo}/tar.gz/${rev}`, headers: new Headers() });
        if (!response.ok) throw new Error(`${owner}/${repo}: ${response.status}`);
        return response.body;
      };
      const source = await sources.add(rev, download, report);
      const inputs = await inputsAt(vm, this.#directory, { owner, repo, rev });
      if (inputs.length) await lockInputs(vm, this.#directory, inputs, { owner, repo, rev, ...source });
      else if (await isNewest({ owner, repo, rev })) await vm.exec('sh', ['-c', PIN, 'pin', source.path], { user: 'user' });
      say(inputs.length && this.#updating ? `only ${(await otherInputs(vm, this.#directory, inputs, this.#updating)).join(' ')}` : 'again');
    } catch (error) {
      say(`${error.message}`);
      say('alone');
    }
    end();
  }
}

export class Nix {
  #machine;
  #sources;
  #runs = new Map();

  constructor(machine) {
    this.#machine = machine;
    machine.then(mountCache).catch(console.error);
    this.#sources = machine.then(async (vm) => {
      const sources = new NixSources(vm);
      await sources.restore().catch(console.error);
      return sources;
    });
  }

  answer = async (request) => {
    const url = new URL(request.url);
    if (url.hostname === HOST) return this.#watch(url);
    if (request.url === REGISTRY) return Response.json(await flakeRegistry());
    if (isFromCache(request)) return answerFromCache(request);
    const archive = ARCHIVE.exec(request.url);
    const run = archive && this.#runs.get(TOKEN.exec(request.headers.get('user-agent'))?.[1]);
    if (!run) return answerFromBrowser(request);
    const [, owner = archive[3], repo = archive[4], , , rev] = archive;
    this.#prepare(run, { owner, repo, rev });
    return never;
  };

  #watch(url) {
    const run = new Run(url.searchParams.get('directory'), url.searchParams.get('updating'));
    this.#runs.set(url.pathname.slice(1), run);
    this.#sources.then(() => run.start());
    return new Response(run.answer);
  }

  async #prepare(run, reference) {
    if (run.isHandled) return;
    run.isHandled = true;
    run.prepare(await this.#machine, await this.#sources, reference);
  }
}
