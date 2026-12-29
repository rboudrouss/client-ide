import sys

import kiwisolver
import msgpack._cmsgpack

x = kiwisolver.Variable('x')
solver = kiwisolver.Solver()
solver.addConstraint(x >= 3)
solver.addConstraint((x == 1) | 'weak')
solver.updateVariables()
try:
    solver.addConstraint(x <= 1)
except kiwisolver.UnsatisfiableConstraint:
    print(msgpack.unpackb(msgpack.packb([1, 'a', 2.5])), x.value(), 'refused', sys.maxsize)
