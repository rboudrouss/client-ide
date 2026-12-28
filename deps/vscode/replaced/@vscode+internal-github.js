import { authentication, EventEmitter } from 'vscode';

const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.code = status === 401 ? 'authentication' : 'request';
    this.status = status;
  }
}

const VIEWER_INFO = 'query ($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { defaultBranchRef { name } viewerPermission } }';
const RULESETS = `query ($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { rulesets(includeParents: true, first: 100) {
  nodes { name enforcement target conditions { refName { include exclude } } rules(type: PULL_REQUEST) { totalCount } }
} } }`;
const ASSIGNABLE_USERS = 'query ($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { assignableUsers(first: 100) { nodes { id login name email avatarUrl } } } }';
const COMMIT_AUTHOR = `query ($owner: String!, $repo: String!, $commit: String!) { repository(owner: $owner, name: $repo) {
  object(expression: $commit) { ... on Commit { author { name email avatarUrl user { id login } } } }
} }`;

export async function getClient(sessionId) {
  const findSession = async () => {
    const accounts = await authentication.getAccounts('github');
    const sessions = await Promise.all(accounts.map((account) => authentication.getSession('github', ['repo', 'workflow', 'user:email', 'read:user'], { silent: true, account })));
    return sessions.find((session) => session?.id === sessionId);
  };
  const session = await findSession();
  if (!session) throw new GitHubError('This GitHub session has ended.', 401);

  const invalidated = new EventEmitter();
  const listener = authentication.onDidChangeSessions(async ({ provider }) => {
    if (provider.id === 'github' && !await findSession()) invalidated.fire();
  });

  const send = async (method, path, body) => {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${session.accessToken}`, ...body && { 'content-type': 'application/json' } },
      body: body && JSON.stringify(body),
    });
    const answer = await response.json();
    if (response.status === 401) invalidated.fire();
    if (!response.ok) throw new GitHubError(answer.message, response.status);
    return answer;
  };
  const get = (path, parameters = {}) => send('GET', `${path}?${new URLSearchParams(parameters)}`);
  const query = async (text, variables) => {
    const { data, errors } = await send('POST', '/graphql', { query: text, variables });
    if (!data?.repository) throw new GitHubError(errors?.[0]?.message ?? 'The repository was not found.');
    return data.repository;
  };
  const at = ({ owner, repo }) => `/repos/${owner}/${repo}`;

  return {
    onDidInvalidate: invalidated.event,
    dispose() {
      listener.dispose();
      invalidated.dispose();
    },
    users: { getAuthenticated: () => get('/user') },
    search: { repositories: async (q) => (await get('/search/repositories', { q })).items },
    pullRequests: { create: (repository, content) => send('POST', `${at(repository)}/pulls`, content) },
    repositories: {
      get: (repository) => get(at(repository)),
      create: (settings) => send('POST', '/user/repos', settings),
      fork: (repository) => send('POST', `${at(repository)}/forks`),
      listBranches: (repository, page) => get(`${at(repository)}/branches`, page),
      listForAuthenticatedUser: (page) => get('/user/repos', page),
      getViewerInfo: (repository) => query(VIEWER_INFO, repository),
      listRulesetConnection: async (repository) => (await query(RULESETS, repository)).rulesets,
      listAssignableUsers: async (repository) => (await query(ASSIGNABLE_USERS, repository)).assignableUsers,
      getCommitAuthor: async (repository, commit) => (await query(COMMIT_AUTHOR, { ...repository, commit })).object?.author,
    },
  };
}
