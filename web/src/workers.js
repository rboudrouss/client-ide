import extensionHostWorkerMain from './extensions/host.worker.js?worker&url';
import LanguageDetectionWorker from '@codingame/monaco-vscode-language-detection-worker-service-override/worker?worker&url';
import NotebookEditorWorker from '@codingame/monaco-vscode-notebook-service-override/worker?worker&url';
import OutputLinkDetectionWorker from '@codingame/monaco-vscode-output-service-override/worker?worker&url';
import LocalFileSearchWorker from '@codingame/monaco-vscode-search-service-override/worker?worker&url';
import TextMateWorker from '@codingame/monaco-vscode-textmate-service-override/worker?worker&url';
import editorWorkerService from 'monaco-editor/esm/vs/editor/editor.worker.js?worker&url';

const WORKERS = {
  editorWorkerService, extensionHostWorkerMain, LanguageDetectionWorker, LocalFileSearchWorker, NotebookEditorWorker, OutputLinkDetectionWorker, TextMateWorker,
};

window.MonacoEnvironment = {
  getWorkerUrl: (_, label) => WORKERS[label],
  getWorkerOptions: () => ({ type: 'module' }),
};
