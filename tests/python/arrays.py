import warnings

import numpy as np

print(np.arange(3).dtype, np.array([1, 2]).sum().dtype, np.dtype(int), repr(np.argsort([3, 1, 2])), np.bincount(np.array([1, 1, 2])))
print(np.arange(1, 21).prod(), np.linalg.solve([[3.0, 1.0], [1.0, 2.0]], [9.0, 8.0]), np.fft.fft([1, 2, 3, 4]))
print(np.random.default_rng(1).normal(size=3), np.random.RandomState(1).randint(0, 100, 5))

values = np.array([1.0, 0.0, -1.0, np.inf])
for operation in (
    lambda: values / 0,
    lambda: np.log(values),
    lambda: np.sqrt(values),
    lambda: np.exp(values * 1000),
    lambda: values - values,
    lambda: np.float64(1) / 0,
    lambda: np.array([1, 2]) // 0,
    lambda: np.array([np.nan]).astype(int),
    lambda: np.divmod(np.inf, 1.0),
    lambda: np.array([1e308, 1e308]).sum(),
):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        print(operation(), [str(warning.message) for warning in caught])
try:
    np.linalg.inv(np.zeros((2, 2)))
except np.linalg.LinAlgError as error:
    print(error)

mapped = np.memmap("/tmp/mapped-array", dtype=float, mode="w+", shape=(1000, 10))
mapped[500] = np.arange(10)
del mapped
print(np.memmap("/tmp/mapped-array", dtype=float, mode="r").sum())
