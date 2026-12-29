"""Runs the cells of a notebook. Requests come as lines of JSON on the standard input, and events leave the same way."""

import ast
import asyncio
import base64
import builtins
import importlib.util
import inspect
import io
import json
import linecache
import os
import re
import rlcompleter
import shlex
import signal
import site
import subprocess
import sys
import threading
import time
import traceback
import types

BACKEND = 'client_ide_figures'
SHELL_PREFIX = re.compile(r'^(\s*)([\w, ]+=\s*)?([!%])(?!=)(.*)$')
END_OF_OUTPUT = b'\0\x01end of the cell\0'
SHELL = '!'
FLUSH_DELAY = 0.05

requests = os.fdopen(os.dup(0), encoding='utf-8')
events = os.fdopen(os.dup(1), 'w', encoding='utf-8')
sending = threading.Lock()


def send(type, **details):
    if type != 'stream':
        for stream in (sys.stdout, sys.stderr):
            stream.flush()
    with sending:
        events.write(json.dumps({'type': type, **details}) + '\n')
        events.flush()


class Stream(io.TextIOBase):
    encoding = 'utf-8'
    errors = 'replace'

    def __init__(self, name, descriptor):
        self.name = name
        self.descriptor = descriptor
        self.waiting = []
        self.flushed = 0
        self.lock = threading.RLock()

    def write(self, text):
        if not isinstance(text, str):
            raise TypeError(f'write() argument must be str, not {type(text).__name__}')
        with self.lock:
            self.waiting.append(text)
        if time.monotonic() - self.flushed > FLUSH_DELAY:
            self.flush()
        return len(text)

    def flush(self):
        with self.lock:
            text = ''.join(self.waiting)
            self.waiting.clear()
            self.flushed = time.monotonic()
            if text:
                send('stream', name=self.name, text=text)

    def writable(self):
        return True

    def fileno(self):
        return self.descriptor


class OutputOfPrograms:
    """What other programs and libraries in C write to the descriptors of the standard outputs."""

    def __init__(self, name, descriptor):
        self.name = name
        self.descriptor = descriptor
        self.drained = threading.Event()
        self.reading, writing = os.pipe()
        os.dup2(writing, descriptor)
        os.close(writing)
        threading.Thread(target=self.forward, daemon=True).start()

    def forward(self):
        kept = b''
        while data := os.read(self.reading, 65536):
            data = kept + data
            ended = data.endswith(END_OF_OUTPUT)
            text = data.removesuffix(END_OF_OUTPUT)
            kept = b''
            try:
                decoded = text.decode()
            except UnicodeDecodeError as error:
                incomplete = not ended and error.end == len(text) and len(text) - error.start < 4
                decoded, kept = (text[:error.start].decode(), text[error.start:]) if incomplete else (text.decode(errors='replace'), b'')
            if decoded:
                send('stream', name=self.name, text=decoded)
            if ended:
                self.drained.set()

    def drain(self):
        self.drained.clear()
        os.write(self.descriptor, END_OF_OUTPUT)
        self.drained.wait()


def ask(prompt='', password=False):
    send('input', prompt=str(prompt), password=password)
    answer = json.loads(requests.readline()).get('answer')
    if answer is None:
        raise KeyboardInterrupt
    return answer


REPRESENTATIONS = {
    'text/html': '_repr_html_',
    'text/markdown': '_repr_markdown_',
    'image/svg+xml': '_repr_svg_',
    'image/png': '_repr_png_',
    'image/jpeg': '_repr_jpeg_',
    'text/latex': '_repr_latex_',
    'application/json': '_repr_json_',
}


def encoded(content):
    if isinstance(content, bytes):
        return {'base64': base64.b64encode(content).decode()}
    return content if isinstance(content, str) else json.dumps(content)


def bundle_of(value):
    bundle = {}
    everything = getattr(value, '_repr_mimebundle_', None)
    if everything and not isinstance(value, type):
        found = everything()
        bundle.update(found[0] if isinstance(found, tuple) else found or {})
    if not isinstance(value, type):
        for kind, method in REPRESENTATIONS.items():
            represent = getattr(value, method, None)
            found = represent() if kind not in bundle and callable(represent) else None
            if isinstance(found, tuple):
                found = found[0]
            if found is not None:
                bundle[kind] = found
    if isinstance(bundle.get('image/png'), str):
        bundle['image/png'] = base64.b64decode(bundle['image/png'])
    bundle.setdefault('text/plain', plain(value))
    return {kind: encoded(content) for kind, content in bundle.items()}


def plain(value):
    from pprint import pformat
    return pformat(value, width=88, sort_dicts=False) if type(value) in (dict, list, tuple, set, frozenset) else repr(value)


def display(*values, raw=False, **_):
    for value in values:
        send('display', data={kind: encoded(content) for kind, content in value.items()} if raw else bundle_of(value))


def clear_output(wait=False):
    send('clear', wait=wait)


def content_of(data, url, filename):
    if filename:
        with open(filename, 'rb') as file:
            return file.read()
    if url or isinstance(data, str) and re.match('https?://', data):
        from urllib.request import urlopen
        return urlopen(url or data).read()
    if isinstance(data, str) and os.path.exists(data):
        return content_of(None, None, data)
    return data


class Displayed:
    def __init__(self, data=None, url=None, filename=None, **options):
        self.data = content_of(data, url, filename)
        self.options = options

    @property
    def text(self):
        return self.data.decode() if isinstance(self.data, bytes) else self.data

    def __repr__(self):
        return f'<IPython.core.display.{type(self).__name__} object>'


def shown_as(name, method, transform=lambda text: text):
    return type(name, (Displayed,), {method: lambda self: transform(self.text), '__init__': lambda self, data=None, url=None, filename=None, **options: Displayed.__init__(self, data, None if url is None else url, filename, **options)})


class Image(Displayed):
    def _repr_mimebundle_(self):
        kind = 'image/jpeg' if self.data[:2] == b'\xff\xd8' else 'image/gif' if self.data[:3] == b'GIF' else 'image/webp' if self.data[8:12] == b'WEBP' else 'image/png'
        size = ' '.join(f'{name}="{self.options[name]}"' for name in ('width', 'height') if self.options.get(name))
        if size:
            return {'text/html': f'<img src="data:{kind};base64,{base64.b64encode(self.data).decode()}" {size}>'}
        return {kind: self.data}


class IFrame:
    def __init__(self, src, width, height, **_):
        self.html = f'<iframe src="{src}" width="{width}" height="{height}" frameborder="0" allowfullscreen></iframe>'

    def _repr_html_(self):
        return self.html


class Events:
    def __init__(self):
        self.callbacks = {}

    def register(self, event, callback):
        callbacks = self.callbacks.setdefault(event, [])
        if callback not in callbacks:
            callbacks.append(callback)

    def unregister(self, event, callback):
        self.callbacks.get(event, []).remove(callback)

    def trigger(self, event):
        for callback in list(self.callbacks.get(event, [])):
            callback()


class Shell:
    """What get_ipython() returns."""

    def __init__(self, names):
        self.user_ns = names
        self.events = Events()
        self.config = {}

    def enable_gui(self, name=None):
        pass

    def run_line_magic(self, name, line):
        return run_magic(f'{name} {line}')

    def run_cell_magic(self, name, line, cell):
        return CELL_MAGICS[name](line, cell)

    def system(self, command):
        return run_shell(command)

    def getoutput(self, command):
        return run_shell(command, captured=True)


class FiguresFinder:
    @classmethod
    def find_spec(cls, name, path=None, target=None):
        return importlib.util.spec_from_loader(name, cls) if name == BACKEND else None

    @staticmethod
    def create_module(spec):
        return None

    @staticmethod
    def exec_module(module):
        from matplotlib.backends import backend_agg
        vars(module).update({name: value for name, value in vars(backend_agg).items() if not name.startswith('__')})
        module.show = show_figures


def add_modules(shell):
    package, displaying = (types.ModuleType(name) for name in ('IPython', 'IPython.display'))
    for name, value in {
        'display': display, 'clear_output': clear_output, 'Image': Image, 'IFrame': IFrame,
        'HTML': shown_as('HTML', '_repr_html_'), 'Markdown': shown_as('Markdown', '_repr_markdown_'),
        'SVG': shown_as('SVG', '_repr_svg_'), 'Latex': shown_as('Latex', '_repr_latex_'),
        'Math': shown_as('Math', '_repr_latex_', lambda text: f'$\\displaystyle {text}$'),
        'JSON': type('JSON', (Displayed,), {'_repr_json_': lambda self: self.data}),
    }.items():
        setattr(displaying, name, value)
    package.__path__ = []
    package.version_info = (9, 0, 0, '')
    package.__version__ = '9.0.0'
    package.display = displaying
    package.get_ipython = lambda: shell
    sys.modules.update({'IPython': package, 'IPython.display': displaying})
    sys.meta_path.append(FiguresFinder)


def show_figures(*_, **__):
    plots = sys.modules.get('matplotlib.pyplot')
    if not plots or plots.get_backend().removeprefix('module://') != BACKEND:
        return
    for number in plots.get_fignums():
        figure = plots.figure(number)
        if figure.axes or figure.lines or figure.texts or figure.images or figure.patches:
            image = io.BytesIO()
            figure.savefig(image, format='png', bbox_inches='tight', facecolor=figure.get_facecolor())
            width, height = (round(size * figure.dpi) for size in figure.get_size_inches())
            display({'image/png': image.getvalue(), 'text/plain': f'<Figure size {width}x{height} with {len(figure.axes)} Axes>'}, raw=True)
    plots.close('all')


def environment():
    return {name: value for name, value in os.environ.items() if name != 'MPLBACKEND'}


def run_shell(command, captured=False, shell='bash'):
    if captured:
        return subprocess.run([shell, '-c', command], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True, env=environment()).stdout.splitlines()
    code = subprocess.run([shell, '-c', command], stdin=subprocess.DEVNULL, env=environment()).returncode
    names['_exit_code'] = code
    return None


def value_in(braces):
    try:
        return str(eval(braces[1], names))
    except Exception:
        return braces[0]


def filled(command):
    return re.sub(r'\{([^{}]+)\}', value_in, command)


def change_directory(path):
    os.chdir(os.path.expanduser(path or '~'))
    print(os.getcwd())


def install(arguments):
    run_shell(f'{shlex.quote(sys.executable)} -m pip {arguments}')
    import importlib
    importlib.invalidate_caches()


def time_statement(statement):
    import timeit
    timer = timeit.Timer(statement, globals=names)
    count, _ = timer.autorange()
    best = min(timer.repeat(5, count)) / count
    unit, scale = next(((unit, scale) for unit, scale in (('s', 1), ('ms', 1e-3), ('µs', 1e-6)) if best >= scale), ('ns', 1e-9))
    print(f'{best / scale:.3g} {unit} per loop (best of 5 runs, {count} loops each)')


def time_code(code):
    start, processor = time.perf_counter(), time.process_time()
    result = run_code(code)
    print(f'CPU time: {time.process_time() - processor:.3g} s, wall time: {time.perf_counter() - start:.3g} s')
    return result


def choose_backend(name):
    import matplotlib.pyplot as plots
    plots.switch_backend({'inline': f'module://{BACKEND}', '': f'module://{BACKEND}', 'tk': 'tkagg', 'qt': 'qtagg', 'widget': 'tkagg', 'notebook': 'tkagg'}.get(name, name))


def write_file(path, content):
    with open(path, 'w') as file:
        file.write(content)
    print(f'{path} is written')


def show_variables(_):
    for name, value in names.items():
        if not name.startswith('_') and not isinstance(value, types.ModuleType):
            print(f'{name}: {type(value).__name__}')


def run_file(line):
    with open(shlex.split(line)[0]) as file:
        run_code(file.read())


LINE_MAGICS = {
    'cd': change_directory,
    'env': lambda line: os.environ.update([line.split('=', 1)]) if '=' in line else print(*(f'{name}={value}' for name, value in environment().items()), sep='\n'),
    'ls': lambda line: run_shell(f'ls {line}'),
    'matplotlib': choose_backend,
    'pip': install,
    'pwd': lambda _: os.getcwd(),
    'run': run_file,
    'time': time_code,
    'timeit': time_statement,
    'who': show_variables,
    'whos': show_variables,
    'autoreload': lambda _: None,
    'load_ext': lambda _: None,
}
CELL_MAGICS = {
    'bash': lambda _, cell: run_shell(cell),
    'capture': lambda _, cell: run_quietly(cell),
    'html': lambda _, cell: display({'text/html': cell}, raw=True),
    'latex': lambda _, cell: display({'text/latex': cell}, raw=True),
    'markdown': lambda _, cell: display({'text/markdown': cell}, raw=True),
    'script': lambda line, cell: run_shell(f'{line} <<\'END_OF_THE_CELL\'\n{cell}\nEND_OF_THE_CELL'),
    'sh': lambda _, cell: run_shell(cell, shell='sh'),
    'svg': lambda _, cell: display({'image/svg+xml': cell}, raw=True),
    'time': lambda _, cell: time_code(cell),
    'timeit': lambda _, cell: time_statement(cell),
    'writefile': lambda path, cell: write_file(path, cell),
}


def run_quietly(cell):
    outputs = sys.stdout, sys.stderr
    sys.stdout = sys.stderr = io.StringIO()
    try:
        run_code(cell)
    finally:
        sys.stdout, sys.stderr = outputs


def run_magic(line):
    name, _, rest = line.strip().partition(' ')
    if name not in LINE_MAGICS:
        raise NameError(f'there is no %{name} here, only %{", %".join(sorted(LINE_MAGICS))}')
    return LINE_MAGICS[name](rest.strip())


def without_shortcuts(source):
    """Replaces `!command`, `%magic` and `value?` by calls, where the source isn't Python."""
    lines = source.split('\n')
    for i, line in enumerate(lines):
        found = SHELL_PREFIX.match(line)
        if found and is_statement(lines[:i]):
            indentation, target, prefix, rest = found.groups()
            call = f'__shell__({rest!r}, {bool(target)})' if prefix == SHELL else f'__magic__({rest!r})'
            lines[i] = f'{indentation}{target or ""}{call}'
        elif re.fullmatch(r'\s*[\w.]+\?', line) and is_statement(lines[:i]):
            lines[i] = f'help({line.strip()[:-1]})'
    return '\n'.join(lines)


def is_statement(before):
    try:
        ast.parse('\n'.join(before))
        return True
    except SyntaxError as error:
        return 'expected an indented block' in error.msg
    except ValueError:
        return False


def run_code(source, name=None):
    source = without_shortcuts(source)
    name = name or '<cell>'
    linecache.cache[name] = len(source), None, source.splitlines(True), name
    tree = ast.parse(source, name)
    last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) and not source.rstrip().endswith(';') else None
    run_tree(tree, name, 'exec')
    return run_tree(ast.Expression(last.value), name, 'eval') if last else None


def run_tree(tree, name, mode):
    code = compile(tree, name, mode, ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
    if code.co_flags & inspect.CO_COROUTINE:
        return loop.run_until_complete(types.FunctionType(code, names)())
    return eval(code, names)


def run_cell(source, count):
    first, _, rest = source.partition('\n')
    magic = re.match(r'%%(\w+)(.*)', first)
    if magic and magic[1] not in CELL_MAGICS:
        raise NameError(f'there is no %%{magic[1]} here, only %%{", %%".join(sorted(CELL_MAGICS))}')
    result = CELL_MAGICS[magic[1]](magic[2].strip(), rest) if magic else run_code(source, f'<cell {count}>')
    if result is not None:
        names['_'] = result
        send('result', data=bundle_of(result))


def describe(error):
    trace = error.__traceback__
    while trace and trace.tb_frame.f_code.co_filename == describe.__code__.co_filename:
        trace = trace.tb_next
    if isinstance(error, SyntaxError):
        trace = None
    lines = traceback.format_exception(type(error), error, trace, colorize=True) if sys.version_info >= (3, 13) else traceback.format_exception(type(error), error, trace)
    details = {'name': type(error).__name__, 'message': str(error), 'stack': ''.join(lines).rstrip()}
    if isinstance(error, ModuleNotFoundError):
        details['missing'] = error.name
    return details


def notice_new_modules():
    if '' not in sys.path:
        sys.path.insert(0, '')
    importlib.invalidate_caches()
    if site.ENABLE_USER_SITE and os.path.isdir(site.USER_SITE) and site.USER_SITE not in sys.path:
        site.addsitedir(site.USER_SITE)


def execute(source, count):
    error = None
    notice_new_modules()
    signal.signal(signal.SIGINT, signal.default_int_handler)
    if 'matplotlib' not in sys.modules:
        os.environ.setdefault('MPLBACKEND', f'module://{BACKEND}')
    try:
        try:
            shell.events.trigger('pre_execute')
            run_cell(source, count)
            shell.events.trigger('post_execute')
            show_figures()
        finally:
            signal.signal(signal.SIGINT, signal.SIG_IGN)
    except SystemExit:
        pass
    except BaseException as caught:
        error = describe(caught)
        if 'matplotlib.pyplot' in sys.modules:
            sys.modules['matplotlib.pyplot'].close('all')
    for output in outputs:
        output.drain()
    send('done', error=error)


def complete(source):
    text = re.search(r'[\w.]*$', source)[0]
    completer = rlcompleter.Completer(names)
    found = []
    while len(found) < 500 and (name := completer.complete(text, len(found))) is not None:
        found.append(name)
    send('completions', names=[name[text.rfind('.') + 1:].rstrip('( :') for name in found], length=len(text) - text.rfind('.') - 1)


def inspect_name(name):
    try:
        value = eval(name, names)
    except Exception:
        return send('inspected', text=None)
    try:
        signature = f'{name}{inspect.signature(value)}'
    except (TypeError, ValueError):
        signature = f'{name}: {type(value).__name__}'
    documentation = inspect.getdoc(value) if callable(value) or isinstance(value, types.ModuleType) else plain(value)[:2000]
    send('inspected', signature=signature, text=documentation or '')


main = types.ModuleType('__main__')
sys.modules['__main__'] = main
names = main.__dict__
shell = Shell(names)
names.update({'__builtins__': builtins, 'display': display, 'get_ipython': lambda: shell,
              '__shell__': lambda command, captured: run_shell(filled(command), captured), '__magic__': lambda line: run_magic(filled(line))})
builtins.input = ask
__import__('getpass').getpass = lambda prompt='Password: ', stream=None: ask(prompt, True)
add_modules(shell)
sys.path.insert(0, '')
sys.argv = ['']
outputs = [OutputOfPrograms('stdout', 1), OutputOfPrograms('stderr', 2)]
os.dup2(os.open(os.devnull, os.O_RDONLY), 0)
sys.stdout, sys.stderr = Stream('stdout', 1), Stream('stderr', 2)


def flush_regularly():
    while True:
        time.sleep(2 * FLUSH_DELAY)
        for stream in (sys.stdout, sys.stderr):
            stream.flush()


threading.Thread(target=flush_regularly, daemon=True).start()
loop = asyncio.new_event_loop()
asyncio.set_event_loop(loop)
signal.signal(signal.SIGINT, signal.SIG_IGN)
send('ready', version=sys.version.split()[0])
for line in requests:
    match json.loads(line):
        case {'execute': source, 'count': count}:
            execute(source, count)
        case {'complete': source}:
            complete(source)
        case {'inspect': name}:
            inspect_name(name)
