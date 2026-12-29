import builtins
import sys

backend = 'readline'
_plain_input = builtins.input
_keeps_history = True


def _implementation():
    import _pyrepl.readline
    return sys.modules['_pyrepl.readline']


def _forward(name):
    def function(*args):
        return getattr(_implementation(), name)(*args)
    function.__name__ = function.__qualname__ = name
    return function


for _name in (
    'add_history', 'append_history_file', 'clear_history', 'get_begidx', 'get_completer', 'get_completer_delims', 'get_current_history_length', 'get_endidx', 'get_history_item', 'get_history_length',
    'get_line_buffer', 'insert_text', 'parse_and_bind', 'read_history_file', 'remove_history_item', 'replace_history_item', 'set_completer_delims', 'set_history_length', 'set_startup_hook', 'write_history_file',
):
    globals()[_name] = _forward(_name)


def set_completer(function=None):
    wrapper = getattr(_implementation(), '_wrapper', None)
    if wrapper:
        wrapper.set_completer(function)


def _ignore(*args):
    pass


read_init_file = redisplay = set_completion_display_matches_hook = set_pre_input_hook = _ignore


def set_auto_history(enabled):
    global _keeps_history
    _keeps_history = enabled


def get_completion_type():
    return 0


def _is_terminal(stream, descriptor):
    try:
        return stream.fileno() == descriptor and stream.isatty()
    except (AttributeError, OSError, ValueError):
        return False


def _input(prompt='', /):
    if not _is_terminal(sys.stdin, 0) or not _is_terminal(sys.stdout, 1):
        return _plain_input(prompt)
    implementation = _implementation()
    try:
        implementation._get_reader()
    except implementation._error:
        return _plain_input(prompt)
    sys.stdout.flush()
    line = implementation._wrapper.input(prompt)
    if _keeps_history and line and line != get_history_item(get_current_history_length()):
        add_history(line)
    return line


_input.__name__ = _input.__qualname__ = 'input'
builtins.input = _input
