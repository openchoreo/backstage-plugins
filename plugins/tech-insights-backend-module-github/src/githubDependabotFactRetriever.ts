import type { CacheService } from '@backstage/backend-plugin-api';
import type { FactRetriever } from '@backstage-community/plugin-tech-insights-node';
import {
  DEPENDABOT_RESOLVED_FACT,
  dependabotFacts,
  dependabotSchema,
  listOpenDependabotAlerts,
} from './dependabotFacts';
import { createRepositoryAlertsFactRetriever } from './repositoryAlertsFactRetriever';

export const GITHUB_DEPENDABOT_FACT_RETRIEVER_ID =
  'githubDependabotFactRetriever';

/**
 * The open Dependabot alerts of each component's repository, by advisory
 * severity. The listing takes no branch or ref, so the facts describe the
 * repository rather than the branch the component builds from. GitHub refuses
 * the listing with a 403 or 404 when Dependabot alerts are off, the repository
 * can't be read, or the token lacks Dependabot alerts: read.
 */
export function createGithubDependabotFactRetriever({
  cache,
}: {
  cache: CacheService;
}): FactRetriever {
  return createRepositoryAlertsFactRetriever({
    id: GITHUB_DEPENDABOT_FACT_RETRIEVER_ID,
    version: '0.1.0',
    title: 'GitHub Dependabot',
    description:
      "The open Dependabot alerts of a component's repository, by advisory severity, read from GitHub. They describe the repository, not a branch.",
    schema: dependabotSchema,
    resolvedFact: DEPENDABOT_RESOLVED_FACT,
    list: listOpenDependabotAlerts,
    facts: dependabotFacts,
    alertsLabel: 'Dependabot alerts',
    unreadableHint:
      'Dependabot alerts may be off, or the token needs Dependabot alerts: read',
    factsLabel: 'Dependabot alert facts',
    cache,
  });
}
