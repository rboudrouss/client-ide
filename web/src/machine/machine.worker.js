import { MachineFiles } from '../machine-files.js';
import { NodeHost } from '../node/host.js';
import { serveNodePrograms } from '../node/programs.js';
import { bootMachine } from './boot.js';
import { deleteProject as deleteStoredProject } from '../storage.js';
import { MountedProject } from './project.js';
import { PageService } from './service.js';
import { withShortcuts } from './shortcuts.js';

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
    opening.get(name).then((project) => projects.add(project));
  }
  return opening.get(name);
}

async function deleteProject(name, page) {
  if ([...pages].some((other) => other !== page && other.name === name)) throw new Error(`${name} is open in another tab`);
  await (opening.has(name) ? (await opening.get(name)).delete() : deleteStoredProject(name));
}

addEventListener('message', ({ data: { start, port, name, lock } }) => {
  if (start) return boot(bootMachine({ ...start, announce }));
  const page = new PageService({ port, name, machine, files, node, project: projectNamed(name), deleteProject });
  pages.add(page);
  return navigator.locks.request(lock, { mode: 'shared' }, () => {
    pages.delete(page);
    return page.close();
  });
});
