import { LANGUAGES } from './list.js';

const DIRECTORY = './frameworks/';
const SOURCES = import.meta.glob('./frameworks/**/*', { query: '?raw', import: 'default', eager: true });

const PHP = LANGUAGES.find(({ name }) => name === 'PHP');

function framework(name, directory, main, { packages = [], extensions = [], modules } = {}) {
  const files = Object.fromEntries(Object.entries(SOURCES)
    .filter(([path]) => path.startsWith(`${DIRECTORY}${directory}/`))
    .map(([path, content]) => [`hello-${path.slice(DIRECTORY.length)}`, content]));
  const file = `hello-${directory}/${main}`;
  return { name, packages, extensions, modules, file, content: files[file], files, isReady: !packages.length };
}

const generated = (name, file, command, { packages = [], extensions = [] } = {}) => ({ name, packages, extensions, file, command, isReady: !packages.length });

export const FRAMEWORKS = [
  generated('Django', 'hello_django/hello_django/urls.py',
    'pip install django && django-admin startproject hello_django && python hello_django/manage.py migrate && python hello_django/manage.py runserver'),
  framework('Express', 'express', 'server.js'),
  framework('FastAPI', 'fastapi', 'main.py', { modules: ['fastapi[standard]'] }),
  framework('Flask', 'flask', 'app.py', { modules: ['flask'] }),
  generated('Laravel', 'hello-laravel/routes/web.php', 'composer create-project laravel/laravel hello-laravel && (cd hello-laravel && php85 artisan serve)', PHP),
  framework('React', 'react', 'src/App.jsx'),
  framework('Slim', 'slim', 'public/index.php', PHP),
  framework('Svelte', 'svelte', 'src/App.svelte', { extensions: ['svelte.svelte-vscode'] }),
  framework('Three.js', 'three', 'src/main.js'),
  framework('Vue', 'vue', 'src/App.vue', { extensions: ['Vue.volar'] }),
];
