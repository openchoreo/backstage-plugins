import {
  createServiceFactory,
  resolvePackagePath,
} from '@backstage/backend-plugin-api';
import {
  mockServices,
  startTestBackend,
  TestDatabases,
} from '@backstage/backend-test-utils';
import {
  FactRetriever,
  techInsightsFactRetrieversExtensionPoint,
  type TechInsightCheckRegistry,
  type TechInsightsStore,
} from '@backstage-community/plugin-tech-insights-node';
import {
  JsonRulesEngineFactCheckerFactory,
  type TechInsightJsonRuleCheck,
} from '@backstage-community/plugin-tech-insights-backend-module-jsonfc';
import githubFacts from '@openchoreo/backstage-plugin-tech-insights-backend-module-github';
import openChoreoFacts from '@openchoreo/backstage-plugin-tech-insights-backend-module-openchoreo';
import {
  OpenChoreoTokenService,
  openChoreoTokenServiceRef,
} from '@openchoreo/openchoreo-auth';
import { DynamicCheckRegistry } from './DynamicCheckRegistry';
import {
  EvaluableCheckRegistry,
  StaticCheckRegistry,
} from './EvaluableCheckRegistry';
import { seedOpenChoreoStarterChecks } from './starterChecks';
import { CheckValidator } from './validation';

jest.setTimeout(60_000);

const databases = TestDatabases.create({ ids: ['SQLITE_3'] });

async function createDatabase() {
  const knex = await databases.init('SQLITE_3');
  await knex.migrate.latest({
    directory: resolvePackagePath(
      '@openchoreo/backstage-plugin-tech-insights-backend-module-dynamic-checks',
      'migrations',
    ),
    tableName: 'dynamic_checks_migrations',
  });
  return { knex, registry: new DynamicCheckRegistry(knex) };
}

/** The schemas of the retrievers the starter checks read, as their modules register them. */
async function retrieverSchemas() {
  const retrievers: FactRetriever[] = [];
  const backend = await startTestBackend({
    extensionPoints: [
      [
        techInsightsFactRetrieversExtensionPoint,
        {
          addFactRetrievers: added => {
            retrievers.push(...Object.values(added));
          },
        },
      ],
    ],
    features: [
      githubFacts,
      openChoreoFacts,
      createServiceFactory({
        service: openChoreoTokenServiceRef,
        deps: {},
        factory: () => ({} as OpenChoreoTokenService),
      }),
    ],
  });
  await backend.stop();
  return retrievers.map(retriever => ({
    id: retriever.id,
    ...retriever.schema,
  }));
}

const SAMPLE_ID = 'openchoreo-starter-image-pinned';
const SECRETS_ID = 'openchoreo-starter-no-plaintext-secrets';

const everyEnvironment = (field: string, value: unknown) => ({
  conditions: {
    all: [
      {
        fact: 'openchoreoEnvironmentDeployments',
        path: `$[*].${field}`,
        operator: 'everyFact:equal',
        value,
      },
      { fact: 'openchoreoReleasesResolved', operator: 'equal', value: true },
    ],
  },
});

describe('seedOpenChoreoStarterChecks', () => {
  it('adds the starter checks, published', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);

    const checks = await registry.listAll();
    expect(checks).toHaveLength(11);
    expect(checks.every(check => check.status === 'published')).toBe(true);
    expect(
      checks.every(check => check.id.startsWith('openchoreo-starter-')),
    ).toBe(true);
    expect(await registry.get(SAMPLE_ID)).toMatchObject({
      type: 'json-rules-engine',
      factIds: ['openchoreoDeploymentFactRetriever'],
      filter: { kind: ['Component', 'ReleaseLine'] },
      metadata: { rank: 2, category: 'Security' },
    });
  });

  it('builds every starter rule from facts the retrievers report', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);
    const schemas = await retrieverSchemas();
    const validator = new CheckValidator({
      getLatestSchemas: async () => schemas,
    } as any);

    const problems = await validator.problemsOfEach(await registry.listAll());
    expect(problems.flat()).toEqual([]);
  });

  it('runs every check on components on their release lines too', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);

    const kinds = (check: { filter?: unknown }) =>
      [(check.filter as { kind?: string | string[] }).kind ?? []].flat();
    const onComponents = (await registry.listAll()).filter(check =>
      kinds(check).includes('Component'),
    );
    expect(onComponents).not.toHaveLength(0);
    expect(
      onComponents
        .filter(check => !kinds(check).includes('ReleaseLine'))
        .map(check => check.id),
    ).toEqual([]);
  });

  it('seeds once, so edits, unpublishing and deletion stick', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);

    const pinned = await registry.get(SAMPLE_ID);
    await registry.update(SAMPLE_ID, { ...pinned, name: 'Edited' });
    await registry.unpublish('openchoreo-starter-no-plaintext-secrets');
    await registry.delete('openchoreo-starter-gh-approving-review');

    await seedOpenChoreoStarterChecks(knex);

    expect((await registry.get(SAMPLE_ID)).name).toBe('Edited');
    expect(
      await registry.getStatus('openchoreo-starter-no-plaintext-secrets'),
    ).toBe('draft');
    await expect(
      registry.get('openchoreo-starter-gh-approving-review'),
    ).rejects.toThrow(/not registered/);
    expect(await registry.listAll()).toHaveLength(10);
  });

  it('keeps a check someone already created with a starter id', async () => {
    const { knex, registry } = await createDatabase();
    await registry.register({
      id: SAMPLE_ID,
      type: 'json-rules-engine',
      name: 'Their own check',
      description: 'A check created before the starter checks.',
      factIds: ['openchoreoDeploymentFactRetriever'],
      rule: {
        conditions: {
          all: [
            { fact: 'openchoreoImagePinned', operator: 'equal', value: true },
          ],
        },
      },
    });

    await seedOpenChoreoStarterChecks(knex);

    expect((await registry.get(SAMPLE_ID)).name).toBe('Their own check');
    expect(await registry.getStatus(SAMPLE_ID)).toBe('draft');
    expect(await registry.listAll()).toHaveLength(11);
  });

  it('judges plain secrets and image pinning in every environment', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);

    expect((await registry.get(SECRETS_ID)).rule).toEqual(
      everyEnvironment('plainTextSecretEnvVarCount', 0),
    );
    expect((await registry.get(SAMPLE_ID)).rule).toEqual(
      everyEnvironment('isImagePinned', true),
    );
  });
});

const BUILD = 'openchoreoBuildFactRetriever';
const DEPLOYMENT = 'openchoreoDeploymentFactRetriever';
const ALERTING = 'openchoreoAlertingFactRetriever';

const BUILD_ID = 'openchoreo-starter-build-succeeded';
const READY_ID = 'openchoreo-starter-production-ready';
const ALERT_RULES_ID = 'openchoreo-starter-alert-rules';
const INCIDENTS_ID = 'openchoreo-starter-no-production-incidents';
const BUILD_ALERTING_AND_PRODUCTION_CHECK_IDS = [
  BUILD_ID,
  READY_ID,
  ALERT_RULES_ID,
  INCIDENTS_ID,
];

const CODEOWNERS_ID = 'openchoreo-starter-gh-codeowners';
const SECURITY_POLICY_ID = 'openchoreo-starter-gh-security-policy';

describe('starter checks on builds, readiness, alerting and incidents', () => {
  it('adds the four checks, published, with their tier and category', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);

    const expected = [
      [BUILD_ID, 'Latest build succeeded', BUILD, 1, 'Reliability'],
      [
        READY_ID,
        'Production deployments are ready',
        DEPLOYMENT,
        2,
        'Reliability',
      ],
      [
        ALERT_RULES_ID,
        'Alert rules are configured',
        ALERTING,
        2,
        'Observability',
      ],
      [
        INCIDENTS_ID,
        'No unacknowledged production incidents',
        ALERTING,
        3,
        'Reliability',
      ],
    ] as const;
    for (const [id, name, retriever, rank, category] of expected) {
      const check = await registry.get(id);
      expect(check).toMatchObject({
        type: 'json-rules-engine',
        name,
        factIds: [retriever],
        filter: { kind: ['Component', 'ReleaseLine'] },
        metadata: { rank, category },
      });
      expect(check.description).toEqual(expect.any(String));
      expect(check.metadata?.solution).toEqual(expect.any(String));
      expect(await registry.getStatus(id)).toBe('published');
    }
  });

  it('seeds no CODEOWNERS or security policy check', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);

    await expect(registry.get(CODEOWNERS_ID)).rejects.toThrow(/not registered/);
    await expect(registry.get(SECURITY_POLICY_ID)).rejects.toThrow(
      /not registered/,
    );
  });
});

/** Schemas of the build, deployment and alerting facts, as their retrievers report them. */
const BUILD_ALERTING_AND_PRODUCTION_SCHEMAS = [
  {
    id: BUILD,
    version: '0.2.0',
    openchoreoBuildLastSucceeded: { type: 'boolean', description: '' },
  },
  {
    id: DEPLOYMENT,
    version: '0.3.0',
    openchoreoEnvironmentDeployments: { type: 'set', description: '' },
  },
  {
    id: ALERTING,
    version: '0.1.0',
    openchoreoConfiguredAlertRuleCount: { type: 'integer', description: '' },
    openchoreoEnvironmentAlerts: { type: 'set', description: '' },
    openchoreoAlertCountsResolved: { type: 'boolean', description: '' },
  },
];

type FactsByRetriever = Record<string, Record<string, unknown>>;

function storeOf(
  schemas: Array<Record<string, unknown> & { id: string }>,
  factsByRetriever: FactsByRetriever,
): TechInsightsStore {
  return {
    getLatestSchemas: async (ids?: string[]) =>
      ids ? schemas.filter(s => ids.includes(s.id)) : schemas,
    getLatestFactsByIds: async (ids: string[]) =>
      Object.fromEntries(
        Object.entries(factsByRetriever)
          .filter(([id]) => ids.includes(id))
          .map(([id, facts]) => [
            id,
            {
              id,
              entity: {
                namespace: 'default',
                kind: 'Component',
                name: 'greeter',
              },
              timestamp: { toISO: () => '2026-11-24T00:00:00.000Z' },
              version: '0.1.0',
              facts,
            },
          ]),
      ),
  } as unknown as TechInsightsStore;
}

function checkerOver(
  store: TechInsightsStore,
  checkRegistry: TechInsightCheckRegistry<TechInsightJsonRuleCheck>,
  logger = mockServices.logger.mock(),
) {
  return new JsonRulesEngineFactCheckerFactory({
    checks: [],
    logger,
    checkRegistry,
  }).construct(store);
}

describe('evaluating the build, readiness, alert rule and incident starter checks with jsonfc', () => {
  let checks: TechInsightJsonRuleCheck[];

  beforeAll(async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);
    checks = await registry.getAllPublished(
      BUILD_ALERTING_AND_PRODUCTION_CHECK_IDS,
    );
    if (checks.length !== BUILD_ALERTING_AND_PRODUCTION_CHECK_IDS.length) {
      throw new Error(
        `Expected ${BUILD_ALERTING_AND_PRODUCTION_CHECK_IDS.length} seeded checks to evaluate, found ${checks.length}`,
      );
    }
  });

  async function evaluate(factsByRetriever: FactsByRetriever) {
    const results = await checkerOver(
      storeOf(BUILD_ALERTING_AND_PRODUCTION_SCHEMAS, factsByRetriever),
      new StaticCheckRegistry(checks),
    ).runChecks('component:default/greeter');
    return Object.fromEntries(results.map(r => [r.check.id, r.result]));
  }

  it.each([
    ['a succeeded build', { openchoreoBuildLastSucceeded: true }, true],
    ['a failed build', { openchoreoBuildLastSucceeded: false }, false],
  ])('judges %s', async (_label, facts, expected) => {
    expect(await evaluate({ [BUILD]: facts })).toEqual({
      [BUILD_ID]: expected,
    });
  });

  it('skips the build check when no finished build is retained', async () => {
    expect(await evaluate({ [BUILD]: {} })).toEqual({});
  });

  /** An entry as the retrievers write it: a field set to undefined is left out. */
  const entry = (fields: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );

  const deployment = (fields: Record<string, unknown>) =>
    entry({
      environment: 'development',
      isProduction: false,
      isReleaseSynced: true,
      isReady: true,
      ...fields,
    });
  const production = (fields: Record<string, unknown>) =>
    deployment({ environment: 'production', isProduction: true, ...fields });

  it.each([
    [
      'a ready production deployment beside a development one that is not',
      [deployment({ isReady: false }), production({ isReady: true })],
      true,
    ],
    [
      'a production deployment that is not ready',
      [deployment({}), production({ isReady: false })],
      false,
    ],
    [
      'a line not deployed to production',
      [deployment({ isReady: false })],
      true,
    ],
    ['a single ready production deployment', [production({})], true],
    [
      'a single production deployment that is not ready',
      [production({ isReady: false })],
      false,
    ],
    [
      'a production deployment whose readiness is left out',
      [deployment({}), production({ isReady: undefined })],
      false,
    ],
    [
      'two production deployments, one ready and one with readiness left out',
      [
        production({ environment: 'production-eu' }),
        production({ environment: 'production-us', isReady: undefined }),
      ],
      true,
    ],
    ['an empty list', [], false],
    ['null, the value of an unresolved component', null, false],
  ])('judges readiness with %s', async (_label, deployments, expected) => {
    expect(
      await evaluate({
        [DEPLOYMENT]: { openchoreoEnvironmentDeployments: deployments },
      }),
    ).toEqual({ [READY_ID]: expected });
  });

  it.each([
    ['one alert rule', 1, true],
    ['several alert rules', 3, true],
    ['no alert rule', 0, false],
  ])('judges %s', async (_label, count, expected) => {
    expect(
      await evaluate({
        [ALERTING]: {
          openchoreoConfiguredAlertRuleCount: count,
          openchoreoEnvironmentAlerts: [],
        },
      }),
    ).toMatchObject({ [ALERT_RULES_ID]: expected });
  });

  const alerts = (fields: Record<string, unknown>) =>
    entry({
      environment: 'development',
      isProduction: false,
      hasObservability: true,
      alertsFiredLast30Days: 0,
      criticalAlertsLast30Days: 0,
      incidentsLast30Days: 0,
      openIncidentsLast30Days: 0,
      unacknowledgedIncidentsLast30Days: 0,
      ...fields,
    });
  const productionAlerts = (fields: Record<string, unknown>) =>
    alerts({ environment: 'production', isProduction: true, ...fields });

  it.each([
    [
      'no unacknowledged production incident',
      [alerts({ unacknowledgedIncidentsLast30Days: 4 }), productionAlerts({})],
      true,
    ],
    [
      'an unacknowledged production incident',
      [alerts({}), productionAlerts({ unacknowledgedIncidentsLast30Days: 2 })],
      false,
    ],
    [
      'production without observability',
      [
        alerts({ unacknowledgedIncidentsLast30Days: 4 }),
        productionAlerts({
          hasObservability: false,
          unacknowledgedIncidentsLast30Days: undefined,
        }),
      ],
      true,
    ],
    [
      'a line not deployed to production',
      [alerts({ unacknowledgedIncidentsLast30Days: 4 })],
      true,
    ],
    [
      'two production environments, one clean and one with an unacknowledged incident',
      [
        productionAlerts({ environment: 'production-eu' }),
        productionAlerts({
          environment: 'production-us',
          unacknowledgedIncidentsLast30Days: 3,
        }),
      ],
      false,
    ],
  ])('judges incidents with %s', async (_label, environments, expected) => {
    expect(
      await evaluate({
        [ALERTING]: {
          openchoreoEnvironmentAlerts: environments,
          openchoreoAlertCountsResolved: true,
        },
      }),
    ).toEqual({ [INCIDENTS_ID]: expected });
  });

  // The retriever leaves openchoreoAlertCountsResolved out in each of these.
  it.each([
    [
      'production with observability but the count left out',
      [
        alerts({}),
        productionAlerts({ unacknowledgedIncidentsLast30Days: undefined }),
      ],
    ],
    [
      'two production environments, one clean and one with the count left out',
      [
        productionAlerts({ environment: 'production-eu' }),
        productionAlerts({
          environment: 'production-us',
          unacknowledgedIncidentsLast30Days: undefined,
        }),
      ],
    ],
    [
      'production whose observability is left out',
      [
        productionAlerts({
          hasObservability: undefined,
          unacknowledgedIncidentsLast30Days: undefined,
        }),
      ],
    ],
    [
      'no environment with observability',
      [
        productionAlerts({
          hasObservability: false,
          unacknowledgedIncidentsLast30Days: undefined,
        }),
      ],
    ],
  ])('gives no incident result for %s', async (_label, environments) => {
    expect(
      await evaluate({
        [ALERTING]: { openchoreoEnvironmentAlerts: environments },
      }),
    ).toEqual({});
  });

  it('skips the alerting checks when their facts are left out', async () => {
    expect(await evaluate({ [ALERTING]: {} })).toEqual({});
  });

  it('skips each check whose retriever reported nothing for the line', async () => {
    expect(
      await evaluate({
        [BUILD]: { openchoreoBuildLastSucceeded: true },
      }),
    ).toEqual({ [BUILD_ID]: true });
  });
});

describe('published starter checks whose retriever is not registered', () => {
  it('are left out of evaluation without failing the other checks', async () => {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);
    const store = storeOf(
      BUILD_ALERTING_AND_PRODUCTION_SCHEMAS.filter(
        schema => schema.id !== ALERTING,
      ),
      {
        [BUILD]: { openchoreoBuildLastSucceeded: true },
        [DEPLOYMENT]: {
          openchoreoEnvironmentDeployments: [
            { environment: 'production', isProduction: true, isReady: true },
          ],
        },
      },
    );
    const logger = mockServices.logger.mock();

    const results = await checkerOver(
      store,
      new EvaluableCheckRegistry(registry, new CheckValidator(store), logger),
      logger,
    ).runChecks('component:default/greeter');

    const byId = Object.fromEntries(results.map(r => [r.check.id, r.result]));
    expect(byId).toMatchObject({ [BUILD_ID]: true, [READY_ID]: true });
    expect(byId).not.toHaveProperty(ALERT_RULES_ID);
    expect(byId).not.toHaveProperty(INCIDENTS_ID);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        `No fact retriever named ${ALERTING} is registered.`,
      ),
    );
  });
});

describe('evaluating the environment starter checks with jsonfc', () => {
  const ENTITY_REF = 'component:default/greeter';

  async function evaluate(facts: Record<string, unknown>) {
    const { knex, registry } = await createDatabase();
    await seedOpenChoreoStarterChecks(knex);
    const checks = await registry.getAllPublished([SECRETS_ID, SAMPLE_ID]);
    const schemas = (await retrieverSchemas()).filter(s => s.id === DEPLOYMENT);
    const store = {
      getLatestSchemas: async () => schemas,
      getLatestFactsByIds: async () => ({
        [DEPLOYMENT]: {
          id: DEPLOYMENT,
          entity: { namespace: 'default', kind: 'Component', name: 'greeter' },
          timestamp: { toISO: () => '2026-11-24T00:00:00.000Z' },
          version: '0.3.0',
          facts,
        },
      }),
    } as unknown as TechInsightsStore;
    const checker = new JsonRulesEngineFactCheckerFactory({
      checks: [],
      logger: mockServices.logger.mock(),
      checkRegistry: new StaticCheckRegistry(checks),
    }).construct(store);
    const results = await checker.runChecks(ENTITY_REF);
    return Object.fromEntries(results.map(r => [r.check.id, r.result]));
  }

  const entry = (fields: Record<string, unknown>) => ({
    environment: 'development',
    isProduction: false,
    isReleaseSynced: true,
    isReady: true,
    ...fields,
  });

  // An undefined releasesResolved leaves the fact out.
  it.each([
    [
      'every environment clean and pinned',
      [
        entry({ plainTextSecretEnvVarCount: 0, isImagePinned: true }),
        entry({
          environment: 'production',
          isProduction: true,
          plainTextSecretEnvVarCount: 0,
          isImagePinned: true,
        }),
      ],
      true,
      { [SECRETS_ID]: true, [SAMPLE_ID]: true },
    ],
    [
      'one environment with a plain secret on a moving tag',
      [
        entry({ plainTextSecretEnvVarCount: 0, isImagePinned: true }),
        entry({
          environment: 'production',
          isProduction: true,
          plainTextSecretEnvVarCount: 1,
          isImagePinned: false,
        }),
      ],
      true,
      { [SECRETS_ID]: false, [SAMPLE_ID]: false },
    ],
    [
      'a single passing environment',
      [entry({ plainTextSecretEnvVarCount: 0, isImagePinned: true })],
      true,
      { [SECRETS_ID]: true, [SAMPLE_ID]: true },
    ],
    [
      'a single failing environment',
      [entry({ plainTextSecretEnvVarCount: 2, isImagePinned: false })],
      true,
      { [SECRETS_ID]: false, [SAMPLE_ID]: false },
    ],
    [
      'an environment whose release could not be read beside a passing one',
      [
        entry({ plainTextSecretEnvVarCount: 0, isImagePinned: true }),
        entry({ environment: 'production', isProduction: true }),
      ],
      undefined,
      {},
    ],
    [
      'an environment whose release could not be read beside a failing one',
      [
        entry({ plainTextSecretEnvVarCount: 1, isImagePinned: false }),
        entry({ environment: 'production', isProduction: true }),
      ],
      undefined,
      {},
    ],
    [
      'no environment whose release could be read',
      [entry({}), entry({ environment: 'production', isProduction: true })],
      undefined,
      {},
    ],
    [
      'an empty list, which everyFact fails',
      [],
      true,
      { [SECRETS_ID]: false, [SAMPLE_ID]: false },
    ],
    [
      'null, the value of an unresolved component',
      null,
      null,
      { [SECRETS_ID]: false, [SAMPLE_ID]: false },
    ],
  ])('judges %s', async (_label, deployments, releasesResolved, expected) => {
    await expect(
      evaluate({
        openchoreoComponentResolved: deployments !== null,
        openchoreoEnvironmentDeployments: deployments,
        ...(releasesResolved !== undefined && {
          openchoreoReleasesResolved: releasesResolved,
        }),
      }),
    ).resolves.toEqual(expected);
  });

  it('skips both checks for a line that reports no list', async () => {
    await expect(
      evaluate({ openchoreoComponentResolved: true }),
    ).resolves.toEqual({});
  });
});
