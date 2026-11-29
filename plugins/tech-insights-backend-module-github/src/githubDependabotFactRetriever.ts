import type { CacheService } from '@backstage/backend-plugin-api';
import type { FactRetriever } from '@backstage-community/plugin-tech-insights-node';
import { cacheCursor, collectGithubFacts } from './collectGithubFacts';
import {
  DEPENDABOT_RESOLVED_FACT,
  dependabotFacts,
  dependabotSchema,
  listOpenDependabotAlerts,
} from './dependabotFacts';
import { RepositoryAlertsUnreadableError } from './repositoryAlerts';

export const GITHUB_DEPENDABOT_FACT_RETRIEVER_ID =
  'githubDependabotFactRetriever';

// Only the resolved flag, like githubCodeScanningFactRetriever: jsonfc skips a
// check when a fact it reads is absent, but evaluates it when one is null.
const UNRESOLVED_FACTS = { [DEPENDABOT_RESOLVED_FACT]: false };

const CURSOR_KEY = `${GITHUB_DEPENDABOT_FACT_RETRIEVER_ID}:cursor`;

/**
 * The open Dependabot alerts of each component's repository, by advisory
 * severity. The listing takes no branch or ref, so the facts describe the
 * repository rather than the branch the component builds from.
 *
 * A component with no GitHub repository, or whose Dependabot alerts GitHub
 * refuses with a 403 or 404 (Dependabot alerts are off, the repository can't
 * be read, or the token lacks Dependabot alerts: read), gets only
 * `githubDependabotResolved: false`, as in githubCodeScanningFactRetriever.
 * A rate limit stops the run and leaves the cursor on the entity it stopped
 * at. Any other error, such as a 5xx, skips the entity, which keeps its
 * previous facts. A repository on a host with no token or GitHub App gets no
 * facts and costs no request, as GitHub refuses the listing without them.
 */
export function createGithubDependabotFactRetriever({
  cache,
}: {
  cache: CacheService;
}): FactRetriever {
  return {
    id: GITHUB_DEPENDABOT_FACT_RETRIEVER_ID,
    version: '0.1.0',
    title: 'GitHub Dependabot',
    description:
      "The open Dependabot alerts of a component's repository, by advisory severity, read from GitHub. They describe the repository, not a branch.",
    entityFilter: [{ kind: 'component' }],
    schema: dependabotSchema,
    handler: context =>
      collectGithubFacts(
        context,
        async ({ repository, api }) => {
          try {
            const alerts = await listOpenDependabotAlerts(api, repository);
            return {
              [DEPENDABOT_RESOLVED_FACT]: true,
              ...dependabotFacts(alerts),
            };
          } catch (error) {
            if (error instanceof RepositoryAlertsUnreadableError) {
              context.logger.debug(
                `Dependabot alerts for ${repository.owner}/${repository.name} unreadable: ${error.message}; Dependabot alerts may be off, or the token needs Dependabot alerts: read`,
              );
              return UNRESOLVED_FACTS;
            }
            throw error;
          }
        },
        {
          unresolvedFacts: UNRESOLVED_FACTS,
          cursor: cacheCursor(cache, context.logger, CURSOR_KEY),
          requiresCredentials: { facts: 'Dependabot alert facts' },
        },
      ),
  };
}
