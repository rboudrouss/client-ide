import ast, json, sys, threading


class Nested:
    def __init__(self, depth):
        self.depth = depth

    def __repr__(self):
        return repr(Nested(self.depth - 1)) if self.depth else "end"


def recurse(depth):
    return depth and 1 + recurse(depth - 1)


def nested_list(depth):
    result = []
    for _ in range(depth):
        result = [result]
    return result


def survives(function, *arguments):
    try:
        function(*arguments)
    except (RecursionError, MemoryError, SyntaxError):
        pass


def run():
    survives(recurse, 10**9)
    survives(repr, nested_list(100_000))
    survives(json.dumps, nested_list(100_000))
    survives(json.loads, "[" * 100_000)
    survives(ast.parse, "(" * 5000 + ")" * 5000)
    survives(compile, "-" * 50_000 + "1", "source", "eval")
    survives(compile, "a" + ".b" * 3000, "source", "eval")
    sys.setrecursionlimit(100_000)
    survives(repr, Nested(90_000))
    print(recurse(50_000))
    sys.setrecursionlimit(1000)


run()
thread = threading.Thread(target=run)
thread.start()
thread.join()
