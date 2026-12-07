import type { GithubApi } from './githubApi';
import type { GithubRepository } from './repository';

// GitHub's maximum page size for the alerts listings.
const PAGE_SIZE = 100;

/**
 * Thrown for a 403 or 404 from a repository's alerts listing: the feature is
 * off for the repository, or the token lacks the permission to read its
 * alerts. The retriever reports only its resolved fact as false for it, so the
 * component keeps a current fact instead of vanishing once its old facts
 * expire. A rate-limited 403 never gets here, since `getRepo` throws for it
 * first.
 */
export class RepositoryAlertsUnreadableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepositoryAlertsUnreadableError';
  }
}

/**
 * Every open alert of a repository-wide alerts listing, such as
 * `/dependabot/alerts`, which takes no branch or ref.
 *
 * Pages are followed through the `rel="next"` link of each response, as the
 * Dependabot listing only pages by cursor (`after`). Only the link's query is
 * used, on `endpoint` itself, because GitHub may link through
 * `/repositories/{id}` rather than the path `getRepo` builds. `state`,
 * `per_page` and `params` are set on every page, whatever the link carries.
 *
 * Throws `RepositoryAlertsUnreadableError` for a 403 or 404, and a plain error,
 * which skips the entity, for any other status or a body that isn't a list.
 */
export async function listOpenRepositoryAlerts<T>(
  api: GithubApi,
  repository: GithubRepository,
  endpoint: string,
  label: string,
  params: Record<string, string> = {},
): Promise<T[]> {
  const slug = `${repository.owner}/${repository.name}`;
  const fixed = { state: 'open', per_page: String(PAGE_SIZE), ...params };
  const withFixed = (search: string) => {
    const query = new URLSearchParams(search);
    Object.entries(fixed).forEach(([name, value]) => query.set(name, value));
    return query.toString();
  };
  const alerts: T[] = [];
  const requested = new Set<string>();
  let query = withFixed('');
  for (;;) {
    requested.add(query);
    const { status, body, next } = await api.getRepo(
      repository,
      `${endpoint}?${query}`,
    );
    if (status === 403 || status === 404) {
      throw new RepositoryAlertsUnreadableError(
        `GET ${label} of ${slug} returned HTTP ${status}`,
      );
    }
    if (status !== 200) {
      throw new Error(`GET ${label} of ${slug} returned HTTP ${status}`);
    }
    if (!Array.isArray(body)) {
      throw new Error(`GET ${label} of ${slug} returned no list`);
    }
    alerts.push(...body);
    if (!next) {
      return alerts;
    }
    query = withFixed(new URL(next).search);
    if (requested.has(query)) {
      throw new Error(`GET ${label} of ${slug} links back to a page it read`);
    }
  }
}
