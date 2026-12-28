import { chmodSync, writeFileSync } from 'node:fs';
import { startVm } from './vm.mjs';

const [out, script] = process.argv.slice(2);
const EVAL = `nix eval --experimental-features 'nix-command flakes' --store dummy:// --impure`;

const { vm, check } = await startVm({ out, packages: ['nix'] });
const names = (await check(`${EVAL} --json --expr 'builtins.attrNames builtins'`)).stdout.trim();
const { stdout: globals } = await check(`while read -r name; do ${EVAL} --expr "$name" > /dev/null 2>&1 < /dev/null && printf '%s ' "$name"; done; true`, { input: `${JSON.parse(names).join('\n')}\n` });
const language = (await check('nix __dump-language')).stdout.trim();
await vm.stop();

writeFileSync(script, `#!/bin/bash
if [ "$1" = __dump-language ]; then
  cat << 'END'
${language}
END
elif [ "\${!#}" = 'builtins.attrNames builtins' ]; then
  cat << 'END'
${names}
END
else
  [[ " ${globals}" = *" \${!#} "* ]]
fi
`);
chmodSync(script, 0o755);
process.exit(0);
