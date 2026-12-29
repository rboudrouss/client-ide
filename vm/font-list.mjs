import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { startVm } from './vm.mjs';

const [out, target] = process.argv.slice(2);
const { vm, check } = await startVm({ out, packages: ['font-dejavu', 'py3-matplotlib'] });
await check('python3 -c "import matplotlib.font_manager"');
const { stdout } = await check(`cat ~/.cache/matplotlib/${basename(target)}`);
writeFileSync(target, stdout);
await vm.stop();
process.exit(0);
