import { getService, IWorkbenchExtensionManagementService } from '@codingame/monaco-vscode-api';
import { ENVIRONMENT } from '../environment.js';
import { NAME, PROJECT } from '../projects/current.js';

const BUILT = ['.git', '.venv', '__pycache__', '_build', 'node_modules', 'target'];
const COMPILED = [[0x7f, 0x45, 0x4c, 0x46], [0x00, 0x61, 0x73, 0x6d], [0x21, 0x3c, 0x61, 0x72]];
const SECRET = /(^|\/)(\.env(\..+)?|\.netrc|\.npmrc|\.pypirc|credentials(\.json)?|id_(rsa|dsa|ecdsa|ed25519)|.+\.(pem|key|p12|pfx|keystore))$/i;
const INSTALLED_BY_USER = 1;

const REPOSITORY = `
  git rev-parse --show-prefix 2>/dev/null | grep -qx '' || exit 0
  printf '%s\\0' "$(git ls-files -co --exclude-standard)"
  origin=$(git remote get-url origin 2>/dev/null) || exit 0
  commit=$(git rev-list -1 HEAD 2>/dev/null) || exit 0
  [ -n "$(git branch -r --contains "$commit" 2>/dev/null)" ] || commit=$(git merge-base HEAD '@{upstream}' 2>/dev/null || git merge-base HEAD origin/HEAD 2>/dev/null) || exit 0
  printf '%s\\0' "$origin" "$commit" "$(git diff --name-only --no-renames --diff-filter=d "$commit"; git ls-files -o --exclude-standard)" "$(git diff --name-only --no-renames --diff-filter=D "$commit")"
`;
const PACKAGES = 'grep -vxFf /usr/lib/client-ide/world /etc/apk/world';

const linesOf = (text = '') => text.split('\n').filter(Boolean);

export function publicAddress(origin = '') {
  const [, host, path] = /^(?:ssh:\/\/)?git@([\w.-]+)[:/](.+)$/.exec(origin) ?? [];
  if (host) return `https://${host}/${path}`;
  if (!origin.startsWith('https://')) return undefined;
  const address = new URL(origin);
  Object.assign(address, { username: '', password: '' });
  return address.href;
}

async function repository(vm) {
  const { stdout } = await vm.exec('sh', ['-c', REPOSITORY], { cwd: PROJECT, env: { ...ENVIRONMENT, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.quotePath', GIT_CONFIG_VALUE_0: 'false' } });
  if (!stdout) return {};
  const [kept, origin, commit, changed, deleted] = stdout.split('\0');
  const url = publicAddress(origin);
  return { kept: new Set(linesOf(kept)), origin: url && commit ? { url, commit, changed: new Set(linesOf(changed)), deleted: linesOf(deleted) } : undefined };
}

async function installedPackages(vm) {
  const { stdout } = await vm.exec('sh', ['-c', PACKAGES]);
  return linesOf(stdout).map((line) => /^[\w.+-]+/.exec(line)?.[0]).filter(Boolean);
}

async function installedExtensions() {
  const installed = await (await getService(IWorkbenchExtensionManagementService)).getInstalled(INSTALLED_BY_USER);
  return installed.map(({ identifier, manifest }) => ({ id: identifier.id, name: manifest.displayName ?? identifier.id }));
}

function reasonToLeave({ path, content }, kept) {
  if (SECRET.test(path)) return 'may hold a secret';
  if (kept && !kept.has(path)) return 'ignored by Git';
  return COMPILED.some((magic) => magic.every((byte, i) => content[i] === byte)) ? 'compiled' : undefined;
}

export async function readContents(vm) {
  const [files, { kept, origin }, packages, extensions] = await Promise.all([vm.projectFiles(BUILT), repository(vm), installedPackages(vm), installedExtensions()]);
  return { name: NAME, files: files.map((file) => ({ ...file, reason: reasonToLeave(file, kept) })), origin, packages, extensions };
}
