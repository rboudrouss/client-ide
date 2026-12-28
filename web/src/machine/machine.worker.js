import { MachineFiles } from '../machine-files.js';
import { NodeHost } from '../node/host.js';
import { serveNodePrograms } from '../node/programs.js';
import { bootMachine } from './boot.js';
import { deleteProject as deleteStoredProject } from '../storage.js';
import { prepareDownloaded } from './programs.js';
import { MountedProject } from './project.js';
import { IDLE_MACHINE, readerOf } from './reader.js';
import { PageService } from './service.js';
import { withShortcuts } from './shortcuts.js';

const GENERATED = ['.git', '_build', 'node_modules'];
const MUCH_MEMORY = 8;

const pages = new Set();
const announce = (...event) => pages.forEach((page) => page.announce(...event));

const { promise: machine, resolve: boot } = Promise.withResolvers();
const opening = new Map();
const projects = new Set();
const machineFiles = new MachineFiles(machine);
const files = withShortcuts(machineFiles, projects);
const node = new NodeHost(machine, files);
serveNodePrograms(machine, files);

function projectNamed(name) {
  if (!opening.has(name)) {
    opening.set(name, MountedProject.open(name, machine));
    opening.get(name).then(async (project) => {
      projects.add(project);
      await Promise.all([machine, project.mounted]);
      if (navigator.deviceMemory >= MUCH_MEMORY) await prepareDownloaded(project.files(GENERATED).map(({ path }) => path));
    });
  }
  return opening.get(name);
}

const EVERYTHING = { machine, files, node, deleteProject, canWrite: true };

function rightsOf(guest, project) {
  if (guest !== 'read') return { ...EVERYTHING, ...(guest && { deleteProject: undefined }) };
  const readable = readerOf(project, files);
  return { ready: machine, machine: IDLE_MACHINE, files: readable, node: new NodeHost(IDLE_MACHINE, readable), canWrite: false };
}

async function deleteProject(name, page) {
  if ([...pages].some((other) => other !== page && other.name === name)) throw new Error(`${name} is open in another tab`);
  await (opening.has(name) ? (await opening.get(name)).delete() : deleteStoredProject(name));
}

addEventListener('message', ({ data: { start, port, name, lock, guest } }) => {
  if (start) return boot(bootMachine({ ...start, announce }));
  const project = projectNamed(name);
  const page = new PageService({ port, name, project, ...rightsOf(guest, project) });
  pages.add(page);
  return navigator.locks.request(lock, { mode: 'shared' }, () => {
    pages.delete(page);
    return page.close();
  });
});
