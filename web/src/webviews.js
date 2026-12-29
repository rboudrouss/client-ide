import { registerAssets } from '@codingame/monaco-vscode-api/assets';
import { FileAccess } from '@codingame/monaco-vscode-api/vscode/vs/base/common/network';
import { webviewsOrigin } from './origins.js';

const DIRECTORY = 'vs/workbench/contrib/webview/browser/pre';

export function isolateWebviews() {
  const origin = webviewsOrigin(window.location.origin);
  registerAssets(Object.fromEntries(['index.html', 'fake.html', 'service-worker.js'].map((name) => {
    const { pathname, search } = new URL(FileAccess.asBrowserUri(`${DIRECTORY}/${name}`).toString(true));
    return [`${DIRECTORY}/${name}`, `${origin}${pathname}${search}`];
  })));
}
