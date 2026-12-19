import { mockServices } from '@backstage/backend-test-utils';
import type {
  FactRetriever,
  TechInsightsStore,
} from '@backstage-community/plugin-tech-insights-node';
import {
  JsonRulesEngineFactCheckerFactory,
  type TechInsightJsonRuleCheck,
} from '@backstage-community/plugin-tech-insights-backend-module-jsonfc';
import { createGithubDependabotFactRetriever } from './githubDependabotFactRetriever';
import { createGithubSecretScanningFactRetriever } from './githubSecretScanningFactRetriever';

const ENTITY_REF = 'component:default/a';

const retrievers: FactRetriever[] = [
  createGithubDependabotFactRetriever({ cache: mockServices.cache.mock() }),
  createGithubSecretScanningFactRetriever({ cache: mockServices.cache.mock() }),
];

function check(
  id: string,
  factId: string,
  conditions: Array<{ fact: string; value: unknown }>,
): TechInsightJsonRuleCheck {
  return {
    id,
    type: 'json-rules-engine',
    name: id,
    description: '',
    factIds: [factId],
    rule: {
      conditions: {
        all: conditions.map(c => ({ ...c, operator: 'equal' })),
      },
    },
  };
}

// The example rules in the README.
const CHECKS = [
  check('no-critical-dependabot', 'githubDependabotFactRetriever', [
    { fact: 'githubDependabotOpenCriticalAlertCount', value: 0 },
  ]),
  check('no-secret-scanning', 'githubSecretScanningFactRetriever', [
    { fact: 'githubSecretScanningOpenAlertCount', value: 0 },
  ]),
  check('dependabot-readable', 'githubDependabotFactRetriever', [
    { fact: 'githubDependabotResolved', value: true },
  ]),
  check('secret-scanning-readable', 'githubSecretScanningFactRetriever', [
    { fact: 'githubSecretScanningResolved', value: true },
  ]),
];

/** A store holding the retrievers' real schemas and the given facts. */
function store(facts: Record<string, Record<string, unknown>>) {
  const schemas = retrievers.map(r => ({
    id: r.id,
    version: r.version,
    entityFilter: r.entityFilter,
    ...r.schema,
  }));
  return {
    getLatestSchemas: async (ids?: string[]) =>
      ids ? schemas.filter(s => ids.includes(s.id)) : schemas,
    getLatestFactsByIds: async (ids: string[]) =>
      Object.fromEntries(
        ids
          .filter(id => facts[id])
          .map(id => [
            id,
            {
              id,
              entity: { namespace: 'default', kind: 'Component', name: 'a' },
              timestamp: { toISO: () => '2026-11-24T00:00:00.000Z' },
              version: '0.1.0',
              facts: facts[id],
            },
          ]),
      ),
  } as unknown as TechInsightsStore;
}

async function results(
  dependabot: Record<string, unknown>,
  secretScanning: Record<string, unknown>,
): Promise<Record<string, boolean>> {
  const checker = new JsonRulesEngineFactCheckerFactory({
    checks: CHECKS,
    logger: mockServices.logger.mock(),
  }).construct(
    store({
      githubDependabotFactRetriever: dependabot,
      githubSecretScanningFactRetriever: secretScanning,
    }),
  );
  const checked = await checker.runChecks(ENTITY_REF);
  return Object.fromEntries(checked.map(r => [r.check.id, r.result]));
}

const dependabot = (critical: number) => ({
  githubDependabotResolved: true,
  githubDependabotOpenCriticalAlertCount: critical,
  githubDependabotOpenHighAlertCount: 4,
  githubDependabotOpenAlertCount: critical + 4,
});

const secretScanning = (open: number) => ({
  githubSecretScanningResolved: true,
  githubSecretScanningOpenAlertCount: open,
});

describe('the README example rules, run through jsonfc', () => {
  it('all pass for readable alerts with nothing open', async () => {
    await expect(results(dependabot(0), secretScanning(0))).resolves.toEqual({
      'no-critical-dependabot': true,
      'no-secret-scanning': true,
      'dependabot-readable': true,
      'secret-scanning-readable': true,
    });
  });

  it('fail the count rules on open alerts and pass the coverage rules', async () => {
    await expect(results(dependabot(1), secretScanning(2))).resolves.toEqual({
      'no-critical-dependabot': false,
      'no-secret-scanning': false,
      'dependabot-readable': true,
      'secret-scanning-readable': true,
    });
  });

  it('give no result for the count rules and fail the coverage rules for unreadable alerts', async () => {
    await expect(
      results(
        { githubDependabotResolved: false },
        { githubSecretScanningResolved: false },
      ),
    ).resolves.toStrictEqual({
      'dependabot-readable': false,
      'secret-scanning-readable': false,
    });
  });
});
