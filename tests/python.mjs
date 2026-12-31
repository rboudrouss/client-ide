import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHttpNetwork } from '../web/src/network/backend.js';
import { startVm } from '../vm/vm.mjs';

const [out] = process.argv.slice(2);
const { backend, certificate } = await createHttpNetwork(({ method, url, headers }) => fetch(url, { method, headers }), { log: (error) => console.log('tls:', error.message) });
const { vm, run, check } = await startVm({
  out,
  net: backend,
  certificate,
  mounts: { '/mnt/python': join(import.meta.dirname, 'python'), '/mnt/guest': join(import.meta.dirname, '../guest') },
  packages: ['python3', 'python3-pyc', 'py3-pip'],
});
await check('sh /mnt/guest/patch-pip.sh', { user: 'root' });
await check('apk add py3-numpy py3-matplotlib py3-matplotlib-tk py3-pandas py3-pillow python3-tkinter font-dejavu xvfb', { user: 'root' });

let failures = 0;
const report = (name, passed, { ms, exitCode, stdout, stderr }) => {
  if (!passed) failures++;
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${name} (${(ms / 1000).toFixed(2)} s)`);
  if (!passed) console.log(`exit ${exitCode}\n${stdout}${stderr}`);
};
const test = async (name, command, expected) => {
  const result = await run(command);
  report(name, result.exitCode === 0 && (expected instanceof RegExp ? expected.test(result.stdout) : result.stdout === expected), result);
};

await test('the WASI python comes first', 'command -v python3 && command -v python', '/opt/wasm/bin/python3\n/opt/wasm/bin/python\n');
await test('python starts', 'python3 -c "print(1)"', '1\n');
const compare = async (script, environment = '') => {
  const emulated = await run(`${environment} /usr/bin/python3 /mnt/python/${script}.py`);
  const wasm = await run(`${environment} python3 /mnt/python/${script}.py`);
  report(`${script}.py prints the same as emulated`, wasm.stdout === emulated.stdout && wasm.exitCode === emulated.exitCode && wasm.stdout, wasm);
  if (wasm.stdout !== emulated.stdout) console.log(`emulated: exit ${emulated.exitCode}\n${emulated.stdout}${emulated.stderr}`);
};
for (const script of ['modules', 'processes', 'mapped', 'arrays', 'pictures', 'tables', 'foreign', 'calls', 'editing', 'parallel', 'shared', 'kept']) await compare(script);
await check('(Xvfb :7 > /tmp/xvfb.log 2>&1 &); until [ -S /tmp/.X11-unix/X7 ]; do sleep 0.1; done');
await compare('windows', 'DISPLAY=:7');
await check('apk del py3-matplotlib-tk python3-tkinter', { user: 'root' });
await test('tkinter needs no package', 'DISPLAY=:7 python3 -c "import tkinter, sys; print(tkinter.Tk().winfo_exists(), sys.executable)"', '1 /opt/wasm/bin/python3\n');
await test('NumPy is native, even after an effect', 'python3 -c "print(1, flush=True); import numpy, sys; print(numpy.arange(4).sum(), sys.executable)"', '1\n6 /opt/wasm/bin/python3\n');
await test('pip installs the version which is native', 'python3 -m venv --system-site-packages /tmp/arrays && /tmp/arrays/bin/pip install -q --disable-pip-version-check --ignore-installed numpy && /tmp/arrays/bin/python -c "import numpy, sys; print(numpy.__file__, numpy.arange(4).sum(), sys.maxsize)"', '/tmp/arrays/lib/python3.14/site-packages/numpy/__init__.py 6 2147483647\n');
await test('shared memory of a single process is native', `python3 -c "import multiprocessing, sys; value = multiprocessing.Value('i', 4); print(value.value, sys.maxsize)"`, '4 2147483647\n');
await test('Matplotlib comes from pip, without a display either', `/tmp/arrays/bin/pip install -q --disable-pip-version-check --ignore-installed matplotlib && /tmp/arrays/bin/python -c "
import matplotlib.pyplot as plt, sys
plt.plot([1, 2]); plt.savefig('/tmp/plot.pdf'); print(plt.get_backend(), plt.__file__, sys.executable)"`, 'agg /tmp/arrays/lib/python3.14/site-packages/matplotlib/pyplot.py /tmp/arrays/bin/python\n');
await check('/tmp/arrays/bin/pip install -q --disable-pip-version-check pydantic jsonschema jiter');
await test('pydantic comes with the version which is native', '/tmp/arrays/bin/python -c "import pydantic_core, sys; print(pydantic_core.__version__, sys.maxsize)"', '2.50.5 2147483647\n');
await compare('models', 'PYTHONPATH=/tmp/arrays/lib/python3.14/site-packages');
await check('/tmp/arrays/bin/pip install -q --disable-pip-version-check scipy');
await test('SciPy comes with the version which is native', '/tmp/arrays/bin/python -c "import scipy.linalg, sys; print(scipy.__version__, scipy.linalg.det([[1, 2], [3, 5]]), sys.maxsize)"', '1.18.1 -1.0 2147483647\n');
await compare('science', 'PYTHONWARNINGS=ignore PYTHONPATH=/tmp/arrays/lib/python3.14/site-packages');
await check('/tmp/arrays/bin/pip install -q --disable-pip-version-check scikit-learn');
await test('scikit-learn prints the same as on x86-64', 'PYTHONWARNINGS=ignore /tmp/arrays/bin/python /mnt/python/learning.py', readFileSync(join(import.meta.dirname, 'python/learning.txt'), 'utf8'));
await test('extensions in C and C++ are compiled from their sources', '/tmp/arrays/bin/pip install -q --disable-pip-version-check --no-binary msgpack,kiwisolver msgpack kiwisolver==1.4.9 --ignore-installed && /tmp/arrays/bin/python /mnt/python/compiled.py', "[1, 'a', 2.5] 3.0 refused 2147483647\n");
await test('those installed for Linux are too', '/tmp/arrays/bin/pip install -q --disable-pip-version-check regex && /tmp/arrays/bin/python /opt/wasm/sdk/bin/compile-extensions && /tmp/arrays/bin/python -c "import regex, sys; print(len(regex.findall(str(1), str(1121))), sys.maxsize)"', /^regex runs natively from now on\.\n3 2147483647\n/m);
await test('and still run on Linux', '/tmp/arrays/bin/python -c "import regex, sys, ctypes; ctypes.CDLL(\'libz.so.1\'); print(len(regex.findall(str(1), str(1121))), sys.maxsize > 2 ** 32)"', '3 True\n');
await test('pip removes both', '/tmp/arrays/bin/pip uninstall -q -y regex && ls -d /tmp/arrays/lib/python3.14/site-packages/regex* || echo none', 'none\n');
await test('unless another one is asked', 'pip download -q --disable-pip-version-check --no-deps -d /tmp/other "numpy>2.4.6" && ls /tmp/other', /^numpy-(?!2\.4\.6)/);
await test('zstd', `python3 -c "from compression import zstd; print(zstd.decompress(zstd.compress(b'text' * 1000)) == b'text' * 1000)"`, 'True\n');
await test('too deep a recursion is an exception', 'python3 /mnt/python/recursion.py', '50000\n50000\n');
await test('a virtual environment with pip', 'python3 -m venv whole && head -1 whole/bin/pip && whole/bin/pip uninstall -y pip | tail -1 && ls whole/lib/python3.14/site-packages whole/bin | grep -c pip; true', /^#!\/.*\/whole\/bin\/python3\n  Successfully uninstalled pip-[\d.]+\n0\n$/);
await test('a virtual environment', 'python3 -m venv --without-pip env && env/bin/python -c "import sys; print(sys.prefix != sys.base_prefix)"', 'True\n');
await test('HTTPS', 'python3 /mnt/python/https.py', '200 True\nHTTP/1.1 200 True\nrefused\n');
await test('pip prefers wheels for every platform', 'pip install -q --disable-pip-version-check --user --break-system-packages --no-warn-script-location requests && python3 -c "import requests; print(requests.get(\'https://pypi.org/simple/six/\').status_code)"', '200\n');
await test('and finds those of Alpine', 'cd /tmp && python3 -m pip download -q --disable-pip-version-check --no-deps markupsafe && ls markupsafe*', /^markupsafe-.*-musllinux_.*_aarch64\.whl\n$/);
await check('python3 -m pip install -q --user --break-system-packages --no-warn-script-location --disable-pip-version-check regex');
await test('a script that needs an extension in C runs on Linux', 'cd /tmp && echo "import sys, regex; print(len(regex.findall(str(1), str(1121))), sys.argv[1:])" > matches.py && python3 matches.py a "b c"', "3 ['a', 'b c']\n");
await test('also in a virtual environment', 'python3 -m venv --without-pip --system-site-packages /tmp/env && . /tmp/env/bin/activate && python -c "import sys, regex; print(sys.prefix)"', '/tmp/env\n');
await test('and one that calls a library of Linux', 'python3 -c "import ctypes, sys; print(ctypes.CDLL(\'libz.so.1\').compressBound(100) > 100, sys.executable)"', 'True /usr/bin/python3\n');
await test('a library that was compiled here is called', `cd /tmp && echo 'struct point { double x, y; }; double sum(struct point p, long long n) { return p.x + p.y + n; }' > sum.c && /opt/wasm/sdk/bin/wasm-cc -shared -fPIC -o libsum.so sum.c && python3 -c "
import ctypes, sys
class Point(ctypes.Structure): _fields_ = [('x', ctypes.c_double), ('y', ctypes.c_double)]
add = ctypes.CDLL('./libsum.so').sum
add.argtypes, add.restype = [Point, ctypes.c_longlong], ctypes.c_double
print(add(Point(1, 0.5), 2**33), sys.executable)"`, '8589934593.5 /opt/wasm/bin/python3\n');
await test('one that can do without it stays', `python3 -c "
try: import regex
except ImportError: print('without')"`, 'without\n');
await test('and one that has already done something fails', 'python3 -c "print(1, flush=True); import regex" 2>&1 | grep -oE "^1|use /usr/bin/python3" | sort -u', '1\nuse /usr/bin/python3\n');

await vm.stop();
process.exit(failures ? 1 : 0);
