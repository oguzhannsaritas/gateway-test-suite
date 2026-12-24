import { ValidationError } from '../utils/validation.js';

const API = 'https://api.github.com';
const REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/u;

export class GitHubError extends Error {
  constructor(status, method) {
    const messages = {
      401: 'GitHub token geçersiz veya süresi dolmuş.',
      403: 'GitHub token bu depoya erişemiyor ya da istek sınırı doldu.',
      404: 'Depo veya dal bulunamadı. Depo adını ve token yetkisini kontrol et.',
    };
    // Tokens made for branch watching have no access to Actions: say what is missing.
    const actions = method.includes('/actions/') && [403, 404].includes(status)
      ? 'GitHub Actions okunamadı. Token’ın bu depo için "Actions: Read-only" izni olduğunu kontrol et.' : null;
    super(actions || messages[status] || `GitHub isteği başarısız oldu (${method}: ${status}).`);
    this.name = 'GitHubError';
    this.code = `GITHUB_${status}`;
    this.statusCode = 502;
  }
}

export function normalizeRepository(input) {
  const value = String(input ?? '').trim().replace(/^https?:\/\/github\.com\//iu, '').replace(/\.git$/iu, '').replace(/\/+$/u, '');
  if (!REPOSITORY.test(value)) throw new ValidationError('Depo "sahip/depo-adi" biçiminde olmalı.');
  return value;
}

/** Read-only GitHub access: enough to verify a repository and watch its branches. */
export function createGitHubService({ fetch: fetchFn = globalThis.fetch } = {}) {
  async function get(token, path) {
    const response = await fetchFn(`${API}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'gateway-testsuite',
      },
    });
    if (!response.ok) throw new GitHubError(response.status, path.split('?')[0]);
    return response.json();
  }

  async function verify({ token, repository }) {
    if (!String(token || '').trim()) throw new ValidationError('GitHub token gerekli.');
    const repo = normalizeRepository(repository);
    const [details, user] = await Promise.all([get(token, `/repos/${repo}`), get(token, '/user').catch(() => null)]);
    return { repository: details.full_name || repo, defaultBranch: details.default_branch || null, login: user?.login || null };
  }

  async function listBranches({ token, repository }) {
    const branches = await get(token, `/repos/${normalizeRepository(repository)}/branches?per_page=100`);
    return (Array.isArray(branches) ? branches : []).map((branch) => String(branch.name));
  }

  /** Current head commit of a branch. */
  async function branchHead({ token, repository, branch }) {
    const data = await get(token, `/repos/${normalizeRepository(repository)}/branches/${encodeURIComponent(branch)}`);
    return { sha: String(data.commit?.sha || ''), message: String(data.commit?.commit?.message || '').split('\n')[0].slice(0, 200) };
  }

  /** Active GitHub Actions workflows of the repository. */
  async function listWorkflows({ token, repository }) {
    const data = await get(token, `/repos/${normalizeRepository(repository)}/actions/workflows?per_page=100`);
    return (data.workflows || []).filter((item) => item.state === 'active')
      .map((item) => ({ id: Number(item.id), name: String(item.name || item.path), path: String(item.path || '') }));
  }

  /** Latest successful run of a workflow on a branch, or null when there is none yet. */
  async function latestWorkflowRun({ token, repository, branch, workflowId }) {
    const query = new URLSearchParams({ branch, status: 'success', per_page: '1' });
    const data = await get(token, `/repos/${normalizeRepository(repository)}/actions/workflows/${Number(workflowId)}/runs?${query}`);
    const run = data.workflow_runs?.[0];
    if (!run) return null;
    return {
      // A re-run keeps its id, so the attempt number is part of its identity.
      cursor: `${run.id}:${run.run_attempt || 1}`,
      sha: String(run.head_sha || ''),
      message: String(run.head_commit?.message || run.display_title || '').split('\n')[0].slice(0, 200),
    };
  }

  return { verify, listBranches, branchHead, listWorkflows, latestWorkflowRun };
}

export default createGitHubService;
