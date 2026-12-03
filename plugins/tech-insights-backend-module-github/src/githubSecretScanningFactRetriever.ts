import type { CacheService } from '@backstage/backend-plugin-api';
import type { FactRetriever } from '@backstage-community/plugin-tech-insights-node';
import { cacheCursor, collectGithubFacts } from './collectGithubFacts';
import { RepositoryAlertsUnreadableError } from './repositoryAlerts';
import {
  SECRET_SCANNING_RESOLVED_FACT,
  listOpenSecretScanningAlerts,
  secretScanningFacts,
  secretScanningSchema,
} from './secretScanningFacts';

export const GITHUB_SECRET_SCANNING_FACT_RETRIEVER_ID =
  'githubSecretScanningFactRetriever';

// Only the resolved flag, like githubCodeScanningFactRetriever: jsonfc skips a
// check when a fact it reads is absent, but evaluates it when one is null.
const UNRESOLVED_FACTS = { [SECRET_SCANNING_RESOLVED_FACT]: false };

const CURSOR_KEY = `${GITHUB_SECRET_SCANNING_FACT_RETRIEVER_ID}:cursor`;

/**
 * The open secret scanning alerts of each component's repository. The listing
 * takes no branch or ref, so the count describes the repository rather than
 * the branch the component builds from, and secret scanning alerts have no
 * severity.
 *
 * A component with no GitHub repository, or whose secret scanning alerts
 * GitHub refuses with a 403 or 404 (secret scanning is off, the repository is
 * public or can't be read, or the token lacks Secret scanning alerts: read),
 * gets only `githubSecretScanningResolved: false`, as in
 * githubCodeScanningFactRetriever. A rate limit stops the run and leaves the
 * cursor on the entity it stopped at. Any other error, such as a 5xx, skips
 * the entity, which keeps its previous facts. A repository on a host with no
 * token or GitHub App gets no facts and costs no request, as GitHub refuses
 * the listing without them.
 */
export function createGithubSecretScanningFactRetriever({
  cache,
}: {
  cache: CacheService;
}): FactRetriever {
  return {
    id: GITHUB_SECRET_SCANNING_FACT_RETRIEVER_ID,
    version: '0.1.0',
    title: 'GitHub Secret Scanning',
    description:
      "The open secret scanning alerts of a component's repository, read from GitHub. They describe the repository, not a branch.",
    entityFilter: [{ kind: 'component' }],
    schema: secretScanningSchema,
    handler: context =>
      collectGithubFacts(
        context,
        async ({ repository, api }) => {
          try {
            const alerts = await listOpenSecretScanningAlerts(api, repository);
            return {
              [SECRET_SCANNING_RESOLVED_FACT]: true,
              ...secretScanningFacts(alerts),
            };
          } catch (error) {
            if (error instanceof RepositoryAlertsUnreadableError) {
              context.logger.debug(
                `Secret scanning alerts for ${repository.owner}/${repository.name} unreadable: ${error.message}; secret scanning may be off, the repository may be public, or the token needs Secret scanning alerts: read`,
              );
              return UNRESOLVED_FACTS;
            }
            throw error;
          }
        },
        {
          unresolvedFacts: UNRESOLVED_FACTS,
          cursor: cacheCursor(cache, context.logger, CURSOR_KEY),
          requiresCredentials: { facts: 'secret scanning alert facts' },
        },
      ),
  };
}
