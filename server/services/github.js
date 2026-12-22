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
    super(messages[status] || `GitHub isteği başarısız oldu (${method}: ${status}).`);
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

  return { verify, listBranches, branchHead };
}

export default createGitHubService;
