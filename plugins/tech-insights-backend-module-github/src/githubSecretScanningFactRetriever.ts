import type { CacheService } from '@backstage/backend-plugin-api';
import type { FactRetriever } from '@backstage-community/plugin-tech-insights-node';
import { createRepositoryAlertsFactRetriever } from './repositoryAlertsFactRetriever';
import {
  SECRET_SCANNING_RESOLVED_FACT,
  listOpenSecretScanningAlerts,
  secretScanningFacts,
  secretScanningSchema,
} from './secretScanningFacts';

export const GITHUB_SECRET_SCANNING_FACT_RETRIEVER_ID =
  'githubSecretScanningFactRetriever';

/**
 * The open secret scanning alerts of each component's repository. The listing
 * takes no branch or ref, so the count describes the repository rather than
 * the branch the component builds from, and secret scanning alerts have no
 * severity. GitHub refuses the listing with a 403 or 404 when secret scanning
 * is off, the repository is public or can't be read, or the token lacks Secret
 * scanning alerts: read.
 */
export function createGithubSecretScanningFactRetriever({
  cache,
}: {
  cache: CacheService;
}): FactRetriever {
  return createRepositoryAlertsFactRetriever({
    id: GITHUB_SECRET_SCANNING_FACT_RETRIEVER_ID,
    version: '0.1.0',
    title: 'GitHub Secret Scanning',
    description:
      "The open secret scanning alerts of a component's repository, read from GitHub. They describe the repository, not a branch.",
    schema: secretScanningSchema,
    resolvedFact: SECRET_SCANNING_RESOLVED_FACT,
    list: listOpenSecretScanningAlerts,
    facts: secretScanningFacts,
    alertsLabel: 'Secret scanning alerts',
    unreadableHint:
      'secret scanning may be off, the repository may be public, or the token needs Secret scanning alerts: read',
    factsLabel: 'secret scanning alert facts',
    cache,
  });
}
