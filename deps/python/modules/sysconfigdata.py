import importlib.machinery
import sys

_compiler = '/opt/wasm/sdk/bin/wasm-cc'
_compiler_of_cxx = '/opt/wasm/sdk/bin/wasm-c++'

exec(importlib.machinery.SourceFileLoader(__name__, f'{sys._stdlib_dir}/{__name__}.py').get_code(__name__))
build_time_vars |= {'CC': _compiler, 'CXX': _compiler_of_cxx, 'LDSHARED': f'{_compiler} -shared', 'LDCXXSHARED': f'{_compiler_of_cxx} -shared'}
