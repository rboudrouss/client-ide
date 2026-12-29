import io
import threading

import numpy as np
from scipy import cluster, fft, integrate, interpolate, io as files, linalg, ndimage, optimize, signal, sparse, spatial, special, stats
from scipy.sparse import linalg as sparse_linalg

random = np.random.default_rng(1)


def show(name, *values):
    print(name, *(np.array2string(np.asarray(value) + 0.0, precision=5, suppress_small=True, threshold=20) for value in values))


matrix = random.normal(size=(40, 40))
symmetric = matrix @ matrix.T + np.eye(40)
vector = random.normal(size=40)
show('solve', np.abs(matrix @ linalg.solve(matrix, vector) - vector).max() < 1e-8, linalg.det(matrix[:5, :5]))
show('factors', linalg.svdvals(matrix)[:5], linalg.eigvalsh(symmetric)[-3:], np.sort(np.abs(linalg.eigvals(matrix)))[-3:])
show('cholesky', np.abs(np.diag(linalg.cholesky(symmetric)))[:5], np.abs(np.diag(linalg.qr(matrix)[1]))[:5])
show('functions', linalg.expm(matrix[:3, :3]), np.real(linalg.sqrtm(symmetric[:3, :3])))
show('complex', np.sort(np.abs(linalg.eigvals(matrix[:6, :6] + 1j * matrix[6:12, :6]))), linalg.norm(linalg.inv(matrix[:6, :6] + 1j)))
show('single', linalg.lstsq(matrix[:, :4].astype(np.float32), vector.astype(np.float32))[0])

show('minimum', optimize.minimize(optimize.rosen, [1.3, 0.7, 0.8], method='BFGS').x, optimize.minimize(optimize.rosen, [1.3, 0.7], method='L-BFGS-B').x)
show('constrained', optimize.minimize(lambda x: (x[0] - 1) ** 2 + (x[1] - 2.5) ** 2, (2, 0), method='SLSQP', bounds=[(0, None)] * 2, constraints={'type': 'ineq', 'fun': lambda x: 2 - x[0] - x[1]}).x)
show('program', optimize.linprog([-1, 4], A_ub=[[-3, 1], [1, 2]], b_ub=[6, 4], bounds=[(None, None), (-3, None)]).x)
show('integers', optimize.milp([-5, -4, -3], constraints=optimize.LinearConstraint([[2, 3, 1], [4, 1, 2], [3, 4, 2]], ub=[5, 11, 8]), integrality=[1, 1, 1]).x)
show('root', optimize.root(lambda x: [x[0] + np.cos(x[1]), x[1] - x[0] ** 2], [0, 0]).x, optimize.brentq(np.cos, 1, 2))
show('fit', optimize.curve_fit(lambda x, a, b: a * np.exp(-b * x), np.linspace(0, 4, 20), 2.5 * np.exp(-1.3 * np.linspace(0, 4, 20)))[0])
show('assignment', optimize.linear_sum_assignment([[4, 1, 3], [2, 0, 5], [3, 2, 2]])[1])

show('integral', integrate.quad(lambda x: np.exp(-x ** 2), -np.inf, np.inf)[0], integrate.dblquad(lambda y, x: x * y, 0, 1, 0, 2)[0])
show('equation', integrate.solve_ivp(lambda t, y: -0.5 * y, [0, 10], [2, 4]).y[:, -1], integrate.odeint(lambda y, t: [y[1], -y[0]], [0, 1], [0, 1, 2])[-1])
show('stiff', integrate.solve_ivp(lambda t, y: [-100 * y[0] + y[1], -y[1]], [0, 1], [1, 1], method='LSODA').y[:, -1])

x = np.linspace(0, 10, 30)
show('splines', interpolate.CubicSpline(x, np.sin(x))(3.3), interpolate.UnivariateSpline(x, np.sin(x), s=0.1)(3.3), interpolate.make_interp_spline(x, np.cos(x))(1.1))
show('surface', interpolate.RBFInterpolator(random.random((20, 2)), np.arange(20.0))([[0.5, 0.5]]), interpolate.griddata(random.random((50, 2)), np.ones(50), [[0.5, 0.5]]))

samples = random.normal(size=1024)
show('transform', np.abs(fft.rfft(samples, workers=2))[:4], np.abs(fft.fft2(samples.reshape(32, 32), workers=2))[0, :3], fft.dct(samples[:8]))
numerator, denominator = signal.butter(4, 0.2)
show('filter', numerator, signal.filtfilt(numerator, denominator, samples)[:4], signal.find_peaks(np.sin(x))[0], signal.fftconvolve(samples, samples)[:3])

grid = sparse.diags_array([-1, 4, -1], offsets=[-1, 0, 1], shape=(100, 100), format='csc')
show('sparse', sparse_linalg.spsolve(grid, np.ones(100))[:4], sparse_linalg.eigsh(grid, k=3, return_eigenvectors=False), sparse_linalg.svds(grid, k=2, return_singular_vectors=False, random_state=1), (grid @ grid).nnz)
show('iterations', sparse_linalg.cg(grid, np.ones(100))[0][:3], sparse.csgraph.shortest_path(sparse.csr_array([[0, 1, 5], [0, 0, 2], [0, 0, 0]]))[0])

points = random.random((60, 2))
show('space', spatial.KDTree(points).query([0.5, 0.5], k=3)[1], spatial.ConvexHull(points).volume, spatial.Delaunay(points).simplices.shape, spatial.distance.pdist(points[:4]))
show('rotation', spatial.transform.Rotation.from_euler('xyz', [90, 45, 30], degrees=True).as_quat())

show('special', special.gamma([0.5, 5]), special.jv(1, 2.0), special.erf(0.3), special.ellipk(0.5), special.hyp2f1(1, 2, 3, 0.5), special.logsumexp([1, 2, 3]))
with special.errstate(all='raise'):
    try:
        special.gammaln(-1.0)
        special.loggamma(0.0)
    except special.SpecialFunctionError as error:
        print('errors', error)

show('laws', stats.norm.cdf(1.96), stats.t.ppf(0.975, 10), stats.gamma(2).mean(), stats.norm.fit(samples), stats.binom.pmf(3, 10, 0.5))
show('tests', stats.ttest_ind(samples[:100], samples[100:200]).pvalue, stats.pearsonr(samples[:50], samples[50:100])[0], stats.ks_2samp(samples[:50], samples[50:100]).pvalue, stats.gaussian_kde(samples)(0.0))

image = random.random((20, 20))
show('image', ndimage.gaussian_filter(image, 2)[0, :3], ndimage.label(image > 0.7)[1], ndimage.zoom(image, 0.5).shape, ndimage.rotate(image, 30).sum())
show('groups', np.sort(cluster.vq.kmeans(np.concatenate([points, points + 5]), 2, seed=1)[0][:, 0]), cluster.hierarchy.linkage(points[:5])[:, 2])

file = io.BytesIO()
files.mmwrite(file, grid)
show('market', files.mmread(io.BytesIO(file.getvalue())).nnz)
file = io.BytesIO()
files.savemat(file, {'image': image})
show('matlab', np.array_equal(files.loadmat(io.BytesIO(file.getvalue()))['image'], image))

results = [None] * 3


def solve(index):
    results[index] = linalg.solve(symmetric, vector)[0]


threads = [threading.Thread(target=solve, args=(index,)) for index in range(3)]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
show('threads', results)
