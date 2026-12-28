import { getService, IInstantiationService, ISearchService } from '@codingame/monaco-vscode-api/services';
import { SearchProviderType } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/search/common/search';
import { LocalFileSearchWorkerClient } from '@codingame/monaco-vscode-search-service-override/vscode/vs/workbench/services/search/browser/searchService';
import { LocalFileSearchWorker } from '@codingame/monaco-vscode-search-service-override/vscode/vs/workbench/services/search/worker/localFileSearch';
import { FileType, Uri } from 'vscode';

const childOf = (files, folder, name, type) => {
  const uri = Uri.joinPath(folder, name);
  return type === FileType.Directory
    ? directoryHandle(files, uri, name)
    : { kind: 'file', name, getFile: async () => new Blob([await files.readFile(uri)]) };
};

const directoryHandle = (files, uri, name) => ({
  kind: 'directory',
  name,
  async* entries() {
    for (const [child, type] of await files.readdir(uri)) yield [child, childOf(files, uri, child, type)];
  },
  async getFileHandle(child) {
    await files.stat(Uri.joinPath(uri, child));
    return childOf(files, uri, child, FileType.File);
  },
});

export async function startSearch(files) {
  Object.defineProperty(LocalFileSearchWorkerClient.prototype, 'fileSystemProvider', { value: { getHandle: async (uri) => directoryHandle(files, uri, '') } });
  LocalFileSearchWorkerClient.prototype._getOrCreateWorker = function getSearchInPage() {
    this.search ??= new LocalFileSearchWorker({ getChannel: () => ({ $sendTextSearchMatch: (match, queryId) => this.sendTextSearchMatch(match, queryId) }) });
    return { proxy: this.search };
  };
  const [instantiation, search] = await Promise.all([getService(IInstantiationService), getService(ISearchService)]);
  const client = instantiation.createInstance(LocalFileSearchWorkerClient);
  for (const type of [SearchProviderType.file, SearchProviderType.text]) search.registerSearchResultProvider('file', type, client);
}
