const markdown = (...source) => ({ cell_type: 'markdown', metadata: {}, source: [source.join('\n')] });
const code = (...source) => ({ cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: [source.join('\n')] });

export const NOTEBOOK = JSON.stringify({
  cells: [
    markdown('# A notebook', '', 'Its Python runs in this page. `Shift+Enter` runs a cell and goes to the next one.'),
    code('import numpy as np', 'import matplotlib.pyplot as plt', '', 'x = np.linspace(0, 4 * np.pi, 400)', 'for k in range(1, 5):', '    plt.plot(x, np.sin(k * x) / k, label=f"sin({k}x) / {k}")', 'plt.legend();'),
    code('from IPython.display import Markdown', '', 'Markdown(f"The mean of $\\\\sin^2$ is **{np.mean(np.sin(x) ** 2):.3f}**")'),
    code('!uname -a', '%pip --version'),
  ],
  metadata: { language_info: { name: 'python' } },
  nbformat: 4,
  nbformat_minor: 5,
}, undefined, 1);
