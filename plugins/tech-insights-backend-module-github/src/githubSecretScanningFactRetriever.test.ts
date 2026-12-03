import { ConfigReader } from '@backstage/config';
import type { Entity } from '@backstage/catalog-model';
import { mockServices } from '@backstage/backend-test-utils';
import type {
  FactRetrieverContext,
  TechInsightFact,
} from '@backstage-community/plugin-tech-insights-node';
import { GithubRateLimitError } from './githubApi';
import { createGithubDependabotFactRetriever } from './githubDependabotFactRetriever';
import { createGithubSecretScanningFactRetriever } from './githubSecretScanningFactRetriever';

const mockGetEntities = jest.fn();
jest.mock('@backstage/catalog-client', () => ({
  CatalogClient: jest.fn().mockImplementation(() => ({
    getEntities: mockGetEntities,
  })),
}));

const mockGetRepo = jest.fn();
jest.mock('./githubApi', () => ({
  ...jest.requireActual('./githubApi'),
  createGithubApi: () => ({ getRepo: mockGetRepo }),
}));

function component(name: string, slug?: string): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Component',
    metadata: {
      name,
      namespace: 'default',
      annotations: slug ? { 'github.com/project-slug': slug } : {},
    },
  };
}

const WITH_TOKEN = {
  integrations: { github: [{ host: 'github.com', token: 'token' }] },
};

const context = (config: object = WITH_TOKEN) =>
  ({
    config: new ConfigReader(config),
    discovery: mockServices.discovery(),
    auth: mockServices.auth(),
    logger: mockServices.logger.mock(),
    entityFilter: [{ kind: 'component' }],
  } as unknown as FactRetrieverContext);

const alerts = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    secret_type: 'github_personal_access_token',
  }));

/**
 * Answers the secret scanning listing by page number, with the next page in
 * the `Link` header, one of the two ways GitHub documents. Any other path
 * answers 404, so the retriever must not need it.
 */
function githubWithSecretScanningAlerts(open: ReturnType<typeof alerts>) {
  mockGetRepo.mockImplementation(async (_repository, path = '') => {
    if (!path.startsWith('/secret-scanning/alerts?')) {
      return { status: 404 };
    }
    const query = new URLSearchParams(path.split('?')[1]);
    if (query.get('state') !== 'open') {
      return { status: 400 };
    }
    const perPage = Number(query.get('per_page'));
    const page = Number(query.get('page') ?? 1);
    const next = new URLSearchParams(query);
    next.set('page', String(page + 1));
    next.delete('hide_secret');
    return {
      status: 200,
      body: open.slice((page - 1) * perPage, page * perPage),
      ...(page * perPage < open.length
        ? {
            next: `https://api.github.com/repositories/1/secret-scanning/alerts?${next}`,
          }
        : {}),
    };
  });
}

const alertRequests = () =>
  mockGetRepo.mock.calls
    .map(([, path]) => String(path))
    .filter(path => path.startsWith('/secret-scanning/alerts'));

const unresolved = { githubSecretScanningResolved: false };

describe('createGithubSecretScanningFactRetriever', () => {
  const retriever = () =>
    createGithubSecretScanningFactRetriever({
      cache: mockServices.cache.mock(),
    });
  const run = async (ctx = context()) =>
    (await retriever().handler(ctx)) as TechInsightFact[];

  beforeEach(() => {
    mockGetRepo.mockReset();
    mockGetEntities.mockReset();
    mockGetEntities.mockResolvedValue({
      items: [component('a', 'org/a')],
    });
  });

  describe('counts', () => {
    it('counts open alerts', async () => {
      githubWithSecretScanningAlerts(alerts(3));
      const [{ facts }] = await run();
      expect(facts).toEqual({
        githubSecretScanningResolved: true,
        githubSecretScanningOpenAlertCount: 3,
      });
      expect(alertRequests()).toEqual([
        '/secret-scanning/alerts?state=open&per_page=100&hide_secret=true',
      ]);
    });

    it('counts more than 100 alerts across pages', async () => {
      githubWithSecretScanningAlerts(alerts(230));
      const [{ facts }] = await run();
      expect(facts.githubSecretScanningOpenAlertCount).toBe(230);
      expect(alertRequests()).toHaveLength(3);
    });

    it('asks GitHub to hide the secrets on every page, even when the next link drops it', async () => {
      githubWithSecretScanningAlerts(alerts(230));
      await run();
      expect(
        alertRequests().map(path =>
          new URLSearchParams(path.split('?')[1]).getAll('hide_secret'),
        ),
      ).toEqual([['true'], ['true'], ['true']]);
    });

    it('reports a real zero for a repository with no open alerts', async () => {
      githubWithSecretScanningAlerts([]);
      const [{ facts }] = await run();
      expect(facts).toEqual({
        githubSecretScanningResolved: true,
        githubSecretScanningOpenAlertCount: 0,
      });
    });
  });

  describe('entities whose alerts cannot be read', () => {
    it('reports only the resolved flag for a component with no repository', async () => {
      mockGetEntities.mockResolvedValue({ items: [component('a')] });
      const [{ facts }] = await run();
      expect(facts).toEqual(unresolved);
      expect(mockGetRepo).not.toHaveBeenCalled();
    });

    it.each([
      ['refuses', 403],
      ['answers 404 (public repository or secret scanning off)', 404],
    ])(
      'reports only the resolved flag, not skipped, when GitHub %s',
      async (_name, status) => {
        mockGetRepo.mockResolvedValue({ status });
        const ctx = context();
        const [{ facts }] = await run(ctx);
        expect(facts).toEqual(unresolved);
        expect(ctx.logger.debug).toHaveBeenCalledWith(
          expect.stringContaining(
            `secret scanning alerts of org/a returned HTTP ${status}`,
          ),
        );
        expect(ctx.logger.warn).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['answers 500', { status: 500 }, 'HTTP 500'],
      ['returns no list', { status: 200, body: null }, 'returned no list'],
    ])(
      'skips the entity rather than reporting it when GitHub %s',
      async (_name, response, message) => {
        mockGetRepo.mockResolvedValue(response);
        const ctx = context();
        await expect(run(ctx)).resolves.toEqual([]);
        expect(ctx.logger.warn).toHaveBeenCalledWith(
          expect.stringContaining(message),
        );
      },
    );

    it('reports nothing and asks GitHub nothing for a host without credentials', async () => {
      mockGetEntities.mockResolvedValue({
        items: [component('a', 'org/a'), component('b', 'org/b')],
      });
      githubWithSecretScanningAlerts(alerts(1));
      const ctx = context({});
      await expect(run(ctx)).resolves.toEqual([]);
      expect(mockGetRepo).not.toHaveBeenCalled();
      expect(ctx.logger.warn).toHaveBeenCalledTimes(1);
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringMatching(/github\.com.*secret scanning alert facts/),
      );
    });

    it('remembers where a rate limit stopped the run', async () => {
      const cache = mockServices.cache.mock();
      mockGetRepo.mockRejectedValue(new GithubRateLimitError(403));
      const results = await createGithubSecretScanningFactRetriever({
        cache,
      }).handler(context());
      expect(results).toEqual([]);
      expect(cache.set).toHaveBeenCalledWith(
        'githubSecretScanningFactRetriever:cursor',
        'component:default/a',
        expect.anything(),
      );
    });
  });

  describe('alongside the Dependabot retriever', () => {
    const answering =
      (dependabot: object, secretScanning: object) =>
      async (_repository: unknown, path = '') => {
        if (path.startsWith('/dependabot/alerts')) return dependabot;
        if (path.startsWith('/secret-scanning/alerts')) return secretScanning;
        return { status: 404 };
      };
    const runBoth = async () => {
      const cache = mockServices.cache.mock();
      const [dependabot] = (await createGithubDependabotFactRetriever({
        cache,
      }).handler(context())) as TechInsightFact[];
      const [secretScanning] = (await createGithubSecretScanningFactRetriever({
        cache,
      }).handler(context())) as TechInsightFact[];
      return { dependabot, secretScanning };
    };

    it('reads its alerts when Dependabot alerts are refused', async () => {
      mockGetRepo.mockImplementation(
        answering({ status: 403 }, { status: 200, body: alerts(2) }),
      );
      const { dependabot, secretScanning } = await runBoth();
      expect(dependabot.facts).toEqual({ githubDependabotResolved: false });
      expect(secretScanning.facts).toEqual({
        githubSecretScanningResolved: true,
        githubSecretScanningOpenAlertCount: 2,
      });
    });

    it('leaves Dependabot readable when its own alerts are refused', async () => {
      mockGetRepo.mockImplementation(
        answering(
          {
            status: 200,
            body: [{ security_advisory: { severity: 'critical' } }],
          },
          { status: 404 },
        ),
      );
      const { dependabot, secretScanning } = await runBoth();
      expect(dependabot.facts).toEqual({
        githubDependabotResolved: true,
        githubDependabotOpenCriticalAlertCount: 1,
        githubDependabotOpenHighAlertCount: 0,
        githubDependabotOpenAlertCount: 1,
      });
      expect(secretScanning.facts).toEqual(unresolved);
    });

    it('keeps a separate cursor from the Dependabot retriever', async () => {
      const cache = mockServices.cache.mock();
      mockGetRepo.mockRejectedValue(new GithubRateLimitError(429));
      await createGithubDependabotFactRetriever({ cache }).handler(context());
      await createGithubSecretScanningFactRetriever({ cache }).handler(
        context(),
      );
      expect(cache.set.mock.calls.map(([key]) => key)).toEqual([
        'githubDependabotFactRetriever:cursor',
        'githubSecretScanningFactRetriever:cursor',
      ]);
    });
  });

  describe('configuration', () => {
    it('registers for components at 0.1.0', () => {
      expect(retriever()).toMatchObject({
        id: 'githubSecretScanningFactRetriever',
        version: '0.1.0',
        title: 'GitHub Secret Scanning',
        entityFilter: [{ kind: 'component' }],
      });
    });

    it('describes exactly the facts it reports', async () => {
      githubWithSecretScanningAlerts([]);
      const [{ facts }] = await run();
      expect(Object.keys(retriever().schema).sort()).toEqual(
        Object.keys(facts).sort(),
      );
    });

    it('says its count describes the repository, not a branch', () => {
      expect(
        retriever().schema.githubSecretScanningOpenAlertCount.description,
      ).toContain('not to a branch');
    });
  });
});
