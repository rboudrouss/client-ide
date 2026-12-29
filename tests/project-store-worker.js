import { openProject } from '../web/src/project-store.js';
import { deleteProject, openDatabase, settled, STORE } from '../web/src/storage.js';

const LARGE = 1_500_000;
const random = (() => {
  let state = 7;
  return (most) => {
    state = Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9 | 0;
    return (state >>> 1) % most;
  };
})();
const same = (first, second) => first.length === second.length && first.every((byte, i) => byte === second[i]);

function treeOf(fs, directory = '', tree = {}) {
  for (const { name, type } of fs.readdir(directory || '/')) {
    const path = `${directory}/${name}`;
    const { mode, mtimeMs } = fs.stat(path);
    tree[path] = type === 'symlink' ? { type, target: fs.readlink(path) } : { type, mode, mtimeMs, ...type === 'file' && { content: fs.readFile(path) } };
    if (type === 'dir') treeOf(fs, path, tree);
  }
  return tree;
}

function expectSame(real, expected) {
  const paths = new Set([...Object.keys(real), ...Object.keys(expected)]);
  for (const path of paths) {
    const [first = {}, second = {}] = [real[path], expected[path]];
    for (const key of ['type', 'mode', 'mtimeMs', 'target']) if (first[key] !== second[key]) throw new Error(`${path}: ${key} is ${first[key]} instead of ${second[key]}`);
    if (first.content && !same(first.content, second.content)) throw new Error(`${path} has another content`);
  }
}

const follow = (project) => project.fs.onChange(({ path, type, to }) => {
  project.markChanged(path);
  if (type === 'rename') project.markChanged(to, true);
});

function changeAnything({ fs }) {
  const paths = Object.keys(treeOf(fs));
  const any = () => paths[random(paths.length)] ?? '/a';
  const directory = () => { const path = any(); return fs.stat(path)?.type === 'dir' ? path : ''; };
  const fresh = () => `${directory()}/n${random(60)}`;
  const write = (path, size) => { const file = fs.exists(path) ? fs.open(path, { write: true, truncate: true }) : fs.create(path, 0o644); file.write(0, new Uint8Array(size).fill(random(256))); };
  const actions = [
    () => write(fresh(), random(3000)), () => write(any(), random(10)), () => write(any(), LARGE), () => write(any(), 0),
    () => fs.mkdir(fresh(), 0o700), () => fs.symlink(fresh(), 'elsewhere'), () => fs.link(any(), fresh()), () => fs.setattr(any(), { mode: random(0o1000), mtimeMs: 1e12 + random(1e9) }),
    () => fs.remove(any(), false), () => fs.remove(any(), true), () => fs.rename(any(), fresh()), () => fs.rename(any(), any()),
  ];
  try {
    actions[random(actions.length)]();
  } catch (error) {
    if (!error.code) throw error;
  }
}

const CASES = {
  async 'a project is found as it was left, whatever has changed'() {
    let project = await openProject('kept', { 'a.txt': 'hello', src: { 'b.txt': 'there' } });
    for (let round = 0; round < 40; round++) {
      follow(project);
      for (let batch = 0; batch < 4; batch++) {
        for (let i = 0; i < 25; i++) changeAnything(project);
        await project.flush();
      }
      const expected = treeOf(project.fs);
      project = await openProject('kept');
      expectSame(treeOf(project.fs), expected);
    }
  },
  async 'one saved by the previous version is read, then compacted'() {
    const database = await openDatabase('client-ide/previous');
    const store = database.transaction(STORE, 'readwrite').objectStore(STORE);
    store.put({ type: 'dir', mode: 0o755 }, '/src');
    store.put({ type: 'file', mode: 0o755, content: new TextEncoder().encode('one') }, '/src/a.sh');
    store.put({ type: 'file', mode: 0o644, content: new Uint8Array(LARGE).fill(3) }, '/large');
    store.put({ type: 'symlink', target: 'src/a.sh' }, '/link');
    await new Promise((resolve) => { store.transaction.oncomplete = resolve; });
    database.onversionchange = () => database.close();
    const project = await openProject('previous');
    const expected = treeOf(project.fs);
    if (new TextDecoder().decode(expected['/src/a.sh'].content) !== 'one' || expected['/large'].content.length !== LARGE || expected['/link'].target !== 'src/a.sh') throw new Error('not read');
    await new Promise((resolve) => { setTimeout(resolve, 6000); });
    const upgraded = await openDatabase('client-ide/previous', 2);
    if ((await settled(upgraded.transaction(STORE).objectStore(STORE).getAllKeys())).join() !== '/large') throw new Error('not compacted');
    upgraded.close();
    expectSame(treeOf((await openProject('previous')).fs), expected);
  },
  async 'what is written again and again does not accumulate'() {
    const project = await openProject('repeated');
    for (let i = 0; i < 60; i++) {
      project.fs.writeFile('/a', new Uint8Array(1_000_000).fill(i));
      project.markChanged('/a');
      await project.flush();
    }
    const database = await openDatabase('client-ide/repeated', 2);
    const records = await settled(database.transaction('journal').objectStore('journal').getAll());
    database.close();
    if (records.length > 36) throw new Error(`${records.length} records`);
    if ((await openProject('repeated')).fs.readFile('/a')[0] !== 59) throw new Error('not the last');
  },
  async 'thousands of files'() {
    let project = await openProject('many');
    const timed = async (name, run) => { const start = performance.now(); const result = await run(); postMessage({ name: `  ${name}: ${Math.round(performance.now() - start)} ms` }); return result; };
    for (let i = 0; i < 20_000; i++) project.fs.writeFile(`/node_modules/p${i % 400}/lib/f${i}.js`, new Uint8Array(1 + random(10_000)).fill(i));
    project.markChanged('/node_modules', true);
    await timed('saved', () => project.flush());
    const expected = treeOf(project.fs);
    project = await timed('opened', () => openProject('many'));
    expectSame(treeOf(project.fs), expected);
    project.fs.rm('/node_modules', { recursive: true });
    project.markChanged('/node_modules');
    await timed('removed', () => project.flush());
    if (treeOf((await openProject('many')).fs).length) throw new Error('not removed');
  },
};

for (const [name, run] of Object.entries(CASES)) {
  try {
    await run();
    postMessage({ name });
  } catch (error) {
    postMessage({ name, error: error.stack });
  }
}
await deleteProject('many').catch(() => {});
postMessage({ isFinished: true });
