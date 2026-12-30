const DIRECTORY = './frameworks/';
const SOURCES = import.meta.glob('./frameworks/**/*', { query: '?raw', import: 'default', eager: true });

function framework(name, directory, main, { extensions = [], modules } = {}) {
  const files = Object.fromEntries(Object.entries(SOURCES)
    .filter(([path]) => path.startsWith(`${DIRECTORY}${directory}/`))
    .map(([path, content]) => [`hello-${path.slice(DIRECTORY.length)}`, content]));
  const file = `hello-${directory}/${main}`;
  return { name, packages: [], extensions, modules, file, content: files[file], files, isReady: true };
}

export const FRAMEWORKS = [
  framework('Express', 'express', 'server.js'),
  framework('FastAPI', 'fastapi', 'main.py', { modules: ['fastapi[standard]'] }),
  framework('Flask', 'flask', 'app.py', { modules: ['flask'] }),
  framework('React', 'react', 'src/App.jsx'),
  framework('Slim', 'slim', 'public/index.php'),
  framework('Svelte', 'svelte', 'src/App.svelte', { extensions: ['svelte.svelte-vscode'] }),
  framework('Three.js', 'three', 'src/main.js'),
  framework('Vue', 'vue', 'src/App.vue', { extensions: ['Vue.volar'] }),
];
