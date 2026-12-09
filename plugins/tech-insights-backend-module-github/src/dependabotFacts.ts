import type { FactRetriever } from '@backstage-community/plugin-tech-insights-node';
import type { GithubApi } from './githubApi';
import type { GithubRepository } from './repository';
import { listOpenRepositoryAlerts } from './repositoryAlerts';

export interface DependabotAlert {
  security_advisory?: { severity?: string | null } | null;
}

/** Open Dependabot alerts of a repository, which the listing reads whole. */
export function listOpenDependabotAlerts(
  api: GithubApi,
  repository: GithubRepository,
): Promise<DependabotAlert[]> {
  return listOpenRepositoryAlerts<DependabotAlert>(
    api,
    repository,
    '/dependabot/alerts',
    'Dependabot alerts',
  );
}

/**
 * The fact that says whether Dependabot alerts could be read for the
 * component, like `githubCodeScanningResolved`. When false it is the only
 * Dependabot fact reported, so jsonfc skips the checks on the others.
 */
export const DEPENDABOT_RESOLVED_FACT = 'githubDependabotResolved';

type FactSchemaField = FactRetriever['schema'][string];

export const dependabotSchema: FactRetriever['schema'] = {
  [DEPENDABOT_RESOLVED_FACT]: {
    type: 'boolean',
    description:
      "Whether the Dependabot alerts of the component's repository could be read. When false (the component names no GitHub repository the portal can read, or GitHub refuses its Dependabot alerts: they are off for the repository or the token lacks Dependabot alerts: read), every other Dependabot fact is left out",
  },
  githubDependabotOpenCriticalAlertCount: severityCount('critical'),
  githubDependabotOpenHighAlertCount: severityCount('high'),
  githubDependabotOpenAlertCount: {
    type: 'integer',
    description:
      "All open Dependabot alerts of the component's repository. Dependabot alerts belong to the repository, not to a branch",
  },
};

function severityCount(severity: string): FactSchemaField {
  return {
    type: 'integer',
    description: `Open Dependabot alerts with advisory severity ${severity} in the component's repository. Dependabot alerts belong to the repository, not to a branch`,
  };
}

/** The counts of a readable repository's open Dependabot alerts. */
export function dependabotFacts(
  alerts: DependabotAlert[],
): Record<string, number> {
  const count = (severity: string) =>
    alerts.filter(a => a.security_advisory?.severity === severity).length;
  return {
    githubDependabotOpenCriticalAlertCount: count('critical'),
    githubDependabotOpenHighAlertCount: count('high'),
    githubDependabotOpenAlertCount: alerts.length,
  };
}
