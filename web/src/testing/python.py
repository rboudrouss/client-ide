import ast
import importlib.util
import json
import os
import pprint
import sys

MESSAGES = os.fdopen(os.dup(1), 'w', buffering=1)


def send(**message):
    MESSAGES.write(json.dumps(message) + '\n')


def is_test_case(node):
    return any(ast.unparse(base).endswith('TestCase') for base in node.bases)


def tests_in(body, file, is_case=False):
    tests = []
    for node in body:
        if isinstance(node, ast.ClassDef) and (is_test_case(node) or node.name.startswith('Test')):
            children = tests_in(node.body, f'{file}::{node.name}', is_test_case(node))
            if not children:
                continue
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith('test'):
            children = []
        else:
            continue
        lines = [node.lineno, node.end_lineno]
        tests.append({'id': f'{file}::{node.name}', 'name': node.name, 'lines': lines, 'children': children, 'isCase': is_case})
    return tests


def discover(files):
    for file in files:
        try:
            with open(file, 'rb') as source:
                send(file=file, tests=tests_in(ast.parse(source.read()).body, file))
        except (OSError, SyntaxError, ValueError) as error:
            send(file=file, tests=None, error=str(error))


def shown(value):
    return value if isinstance(value, str) else pprint.pformat(value)


class PytestReporter:
    def __init__(self):
        self.compared = None

    def pytest_assertrepr_compare(self, op, left, right):
        if op == '==':
            self.compared = {'expected': shown(right), 'actual': shown(left)}

    def pytest_runtest_logstart(self, nodeid):
        self.compared = None
        send(started=nodeid)

    def pytest_collectreport(self, report):
        if report.failed:
            send(broken=report.nodeid, text=report.longreprtext)

    def pytest_runtest_logreport(self, report):
        if report.when != 'call' and report.passed:
            return
        ended = {'ended': report.nodeid, 'outcome': report.outcome, 'seconds': report.duration}
        if report.failed:
            ended |= {'text': report.longreprtext, 'when': report.when, **self.failure(report), **(self.compared or {})}
        elif report.skipped and isinstance(report.longrepr, tuple):
            ended['text'] = report.longrepr[2]
        send(**ended)

    @staticmethod
    def failure(report):
        crash = getattr(report.longrepr, 'reprcrash', None)
        if not crash:
            return {}
        file = os.path.abspath(report.nodeid.partition('::')[0])
        entries = [entry.reprfileloc for entry in report.longrepr.reprtraceback.reprentries if getattr(entry, 'reprfileloc', None)]
        lines = [entry.lineno for entry in entries if os.path.abspath(entry.path) == file]
        return {'message': crash.message, 'line': lines[-1] if lines else None}


def run_pytest(tests):
    import pytest

    return pytest.main(['--rootdir=.', '--color=yes', '-p', 'no:cacheprovider', '--continue-on-collection-errors', *tests], plugins=[PytestReporter()])


def run_unittest(tests):
    import time
    import traceback
    import unittest

    identifiers = {}

    class Reporter(unittest.TextTestResult):
        def startTest(self, test):
            super().startTest(test)
            self.start = time.perf_counter()
            self.outcome = {'outcome': 'passed'}
            send(started=identifier_of(test), isCase=True)

        def fail(self, error):
            kind, value, trace = error
            file = os.path.abspath(sys.modules[self.current.__module__].__file__)
            lines = []
            while trace:
                if trace.tb_frame.f_code.co_filename == file:
                    lines.append(trace.tb_lineno)
                trace = trace.tb_next
            self.outcome = {'outcome': 'failed', 'message': f'{kind.__name__}: {value}', 'text': self._exc_info_to_string(error, self.current), 'line': lines[-1] if lines else None}

        def addFailure(self, test, error):
            super().addFailure(test, error)
            self.current = test
            self.fail(error)

        def addError(self, test, error):
            super().addError(test, error)
            self.current = test
            self.fail(error)
            if not isinstance(test, unittest.TestCase):
                send(broken=str(test), text=self.outcome['text'])

        def addSubTest(self, test, subtest, error):
            super().addSubTest(test, subtest, error)
            if error:
                self.current = test
                self.fail(error)

        def addSkip(self, test, reason):
            super().addSkip(test, reason)
            self.outcome = {'outcome': 'skipped', 'text': reason}

        def stopTest(self, test):
            super().stopTest(test)
            send(ended=identifier_of(test), seconds=time.perf_counter() - self.start, **self.outcome)

    def identifier_of(test):
        return f'{identifiers[test.__module__]}::{type(test).__qualname__}::{test._testMethodName}'

    suite = unittest.TestSuite()
    for test in tests:
        file, *names = test.split('::')
        directory, module = os.path.split(os.path.splitext(file)[0])
        while os.path.exists(os.path.join(directory, '__init__.py')):
            directory, package = os.path.split(directory)
            module = f'{package}.{module}'
        sys.path.insert(0, os.path.abspath(directory))
        identifiers[module] = file
        try:
            importlib.import_module(module)
        except Exception:
            send(broken=file, text=traceback.format_exc())
            continue
        suite.addTests(unittest.defaultTestLoader.loadTestsFromName('.'.join([module, *names])))
    result = unittest.TextTestRunner(resultclass=Reporter, verbosity=2).run(suite)
    return 0 if result.wasSuccessful() else 1


def run(tests, are_cases):
    os.dup2(2, 1)
    sys.path.insert(0, os.getcwd())
    if importlib.util.find_spec('pytest'):
        return run_pytest(tests)
    if are_cases:
        return run_unittest(tests)
    send(lacks='pytest')
    return 1


command, *arguments = sys.argv[1:]
if command == 'discover':
    discover(arguments)
else:
    sys.exit(run(arguments, command == 'run-cases'))
