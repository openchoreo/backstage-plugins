import type { FactRetriever } from '@backstage-community/plugin-tech-insights-node';
import type { GithubApi } from './githubApi';
import type { GithubRepository } from './repository';
import { listOpenRepositoryAlerts } from './repositoryAlerts';

/**
 * Open secret scanning alerts of a repository, which the listing reads whole.
 * GitHub answers 404 when the repository is public or secret scanning is off
 * for it. `hide_secret` keeps the secrets themselves out of the responses,
 * which are only counted.
 */
export function listOpenSecretScanningAlerts(
  api: GithubApi,
  repository: GithubRepository,
): Promise<unknown[]> {
  return listOpenRepositoryAlerts<unknown>(
    api,
    repository,
    '/secret-scanning/alerts',
    'secret scanning alerts',
    { hide_secret: 'true' },
  );
}

/**
 * The fact that says whether secret scanning alerts could be read for the
 * component, like `githubCodeScanningResolved`. When false it is the only
 * secret scanning fact reported, so jsonfc skips the checks on the other.
 */
export const SECRET_SCANNING_RESOLVED_FACT = 'githubSecretScanningResolved';

export const secretScanningSchema: FactRetriever['schema'] = {
  [SECRET_SCANNING_RESOLVED_FACT]: {
    type: 'boolean',
    description:
      "Whether the secret scanning alerts of the component's repository could be read. When false (the component names no GitHub repository the portal can read, or GitHub refuses its secret scanning alerts: secret scanning is off for the repository, the repository is public, or the token lacks Secret scanning alerts: read), githubSecretScanningOpenAlertCount is left out",
  },
  githubSecretScanningOpenAlertCount: {
    type: 'integer',
    description:
      "Open secret scanning alerts of the component's repository. Secret scanning alerts belong to the repository, not to a branch, and have no severity",
  },
};

/** The count of a readable repository's open secret scanning alerts. */
export function secretScanningFacts(alerts: unknown[]): Record<string, number> {
  return { githubSecretScanningOpenAlertCount: alerts.length };
}
