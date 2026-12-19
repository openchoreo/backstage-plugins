import type { CacheService } from '@backstage/backend-plugin-api';
import type {
  FactRetriever,
  TechInsightFact,
} from '@backstage-community/plugin-tech-insights-node';
import { cacheCursor, collectGithubFacts } from './collectGithubFacts';
import type { GithubApi } from './githubApi';
import type { GithubRepository } from './repository';
import { RepositoryAlertsUnreadableError } from './repositoryAlerts';

export interface RepositoryAlertsFactRetrieverOptions<T> {
  id: string;
  version: string;
  title: string;
  description: string;
  schema: FactRetriever['schema'];
  resolvedFact: string;
  list: (api: GithubApi, repository: GithubRepository) => Promise<T[]>;
  facts: (alerts: T[]) => TechInsightFact['facts'];
  /** Opens the debug line for unreadable alerts, such as "Dependabot alerts". */
  alertsLabel: string;
  /** Ends that line with the likely causes and the token permission needed. */
  unreadableHint: string;
  /** Names the facts in the warning for a host without credentials. */
  factsLabel: string;
  cache: CacheService;
}

/**
 * A retriever for the open alerts of each component's repository from one
 * repository-wide listing, such as Dependabot or secret scanning alerts. A
 * readable repository gets `resolvedFact` true and the facts of its alerts.
 *
 * A component with no GitHub repository, or whose alerts GitHub refuses with a
 * 403 or 404, gets only `resolvedFact` false, as in
 * githubCodeScanningFactRetriever. A rate limit stops the run and leaves the
 * cursor on the entity it stopped at. Any other error, such as a 5xx, skips
 * the entity, which keeps its previous facts. A repository on a host with no
 * token or GitHub App gets no facts and costs no request, as GitHub refuses
 * the listing without them.
 */
export function createRepositoryAlertsFactRetriever<T>({
  id,
  version,
  title,
  description,
  schema,
  resolvedFact,
  list,
  facts,
  alertsLabel,
  unreadableHint,
  factsLabel,
  cache,
}: RepositoryAlertsFactRetrieverOptions<T>): FactRetriever {
  // Only the resolved flag: jsonfc skips a check when a fact it reads is
  // absent, but evaluates it when one is null.
  const unresolvedFacts = { [resolvedFact]: false };
  return {
    id,
    version,
    title,
    description,
    entityFilter: [{ kind: 'component' }],
    schema,
    handler: context =>
      collectGithubFacts(
        context,
        async ({ repository, api }) => {
          try {
            const alerts = await list(api, repository);
            return { [resolvedFact]: true, ...facts(alerts) };
          } catch (error) {
            if (error instanceof RepositoryAlertsUnreadableError) {
              context.logger.debug(
                `${alertsLabel} for ${repository.owner}/${repository.name} unreadable: ${error.message}; ${unreadableHint}`,
              );
              return unresolvedFacts;
            }
            throw error;
          }
        },
        {
          unresolvedFacts,
          cursor: cacheCursor(cache, context.logger, `${id}:cursor`),
          requiresCredentials: { facts: factsLabel },
        },
      ),
  };
}
