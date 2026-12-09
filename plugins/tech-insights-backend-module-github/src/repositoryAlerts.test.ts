import { GithubRateLimitError, type GithubApi } from './githubApi';
import type { GithubRepository } from './repository';
import {
  RepositoryAlertsUnreadableError,
  listOpenRepositoryAlerts,
} from './repositoryAlerts';

const repository = {
  owner: 'org',
  name: 'repo',
} as GithubRepository;

function apiReturning(
  ...responses: Array<{ status: number; body?: any; next?: string }>
) {
  const getRepo = jest.fn();
  responses.forEach(r => getRepo.mockResolvedValueOnce(r));
  return { api: { getRepo } as GithubApi, getRepo };
}

const list = (api: GithubApi) =>
  listOpenRepositoryAlerts(api, repository, '/dependabot/alerts', 'alerts');

describe('listOpenRepositoryAlerts', () => {
  it('reads one page of open alerts, 100 at a time', async () => {
    const { api, getRepo } = apiReturning({ status: 200, body: [1, 2] });
    await expect(list(api)).resolves.toEqual([1, 2]);
    expect(getRepo).toHaveBeenCalledTimes(1);
    expect(getRepo).toHaveBeenCalledWith(
      repository,
      '/dependabot/alerts?state=open&per_page=100',
    );
  });

  it('follows the cursor of each next link on its own endpoint', async () => {
    const { api, getRepo } = apiReturning(
      {
        status: 200,
        body: [1, 2],
        next: 'https://api.github.com/repositories/7/dependabot/alerts?state=open&per_page=100&after=YQ%3D%3D',
      },
      {
        status: 200,
        body: [3],
        next: 'https://api.github.com/repositories/7/dependabot/alerts?state=open&per_page=100&after=Yg%3D%3D',
      },
      { status: 200, body: [] },
    );
    await expect(list(api)).resolves.toEqual([1, 2, 3]);
    expect(getRepo.mock.calls.map(([, path]) => path)).toEqual([
      '/dependabot/alerts?state=open&per_page=100',
      '/dependabot/alerts?state=open&per_page=100&after=YQ%3D%3D',
      '/dependabot/alerts?state=open&per_page=100&after=Yg%3D%3D',
    ]);
  });

  it('follows a page-numbered next link too', async () => {
    const { api, getRepo } = apiReturning(
      {
        status: 200,
        body: [1],
        next: 'https://api.github.com/repositories/7/dependabot/alerts?state=open&per_page=100&page=2',
      },
      { status: 200, body: [2] },
    );
    await expect(list(api)).resolves.toEqual([1, 2]);
    expect(getRepo).toHaveBeenLastCalledWith(
      repository,
      '/dependabot/alerts?state=open&per_page=100&page=2',
    );
  });

  it('sets the open state, page size and given params on every page, over the link', async () => {
    const { api, getRepo } = apiReturning(
      {
        status: 200,
        body: [1],
        next: 'https://api.github.com/repositories/7/secret-scanning/alerts?state=resolved&per_page=30&hide_secret=false&page=2',
      },
      {
        status: 200,
        body: [2],
        next: 'https://api.github.com/repositories/7/secret-scanning/alerts?page=3',
      },
      { status: 200, body: [3] },
    );
    await expect(
      listOpenRepositoryAlerts(
        api,
        repository,
        '/secret-scanning/alerts',
        'alerts',
        { hide_secret: 'true' },
      ),
    ).resolves.toEqual([1, 2, 3]);
    expect(getRepo.mock.calls.map(([, path]) => path)).toEqual([
      '/secret-scanning/alerts?state=open&per_page=100&hide_secret=true',
      '/secret-scanning/alerts?state=open&per_page=100&hide_secret=true&page=2',
      '/secret-scanning/alerts?page=3&state=open&per_page=100&hide_secret=true',
    ]);
  });

  it.each([403, 404])(
    'throws RepositoryAlertsUnreadableError for HTTP %s',
    async status => {
      const { api } = apiReturning({ status });
      await expect(list(api)).rejects.toBeInstanceOf(
        RepositoryAlertsUnreadableError,
      );
    },
  );

  it('throws RepositoryAlertsUnreadableError for a refused later page', async () => {
    const { api } = apiReturning(
      {
        status: 200,
        body: [1],
        next: 'https://api.github.com/repositories/7/dependabot/alerts?after=YQ',
      },
      { status: 403 },
    );
    await expect(list(api)).rejects.toBeInstanceOf(
      RepositoryAlertsUnreadableError,
    );
  });

  it('throws a plain error for a server error', async () => {
    const { api } = apiReturning({ status: 500 });
    const error = await list(api).catch(e => e);
    expect(error).not.toBeInstanceOf(RepositoryAlertsUnreadableError);
    expect(error.message).toBe('GET alerts of org/repo returned HTTP 500');
  });

  it('throws a plain error for a body that is not a list', async () => {
    const { api } = apiReturning({ status: 200, body: { message: 'x' } });
    const error = await list(api).catch(e => e);
    expect(error).not.toBeInstanceOf(RepositoryAlertsUnreadableError);
    expect(error.message).toBe('GET alerts of org/repo returned no list');
  });

  it('passes a rate limit on, so the run stops', async () => {
    const getRepo = jest.fn().mockRejectedValue(new GithubRateLimitError(403));
    await expect(list({ getRepo })).rejects.toBeInstanceOf(
      GithubRateLimitError,
    );
  });

  it('stops on a next link back to a page it read', async () => {
    const { api } = apiReturning({
      status: 200,
      body: [1],
      next: 'https://api.github.com/repositories/7/dependabot/alerts?state=open&per_page=100',
    });
    await expect(list(api)).rejects.toThrow('links back to a page it read');
  });
});
