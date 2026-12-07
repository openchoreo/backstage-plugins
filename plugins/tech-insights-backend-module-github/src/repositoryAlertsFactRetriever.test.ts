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

describe.each([
  {
    name: 'Dependabot',
    create: createGithubDependabotFactRetriever,
    id: 'githubDependabotFactRetriever',
    title: 'GitHub Dependabot',
    endpoint: '/dependabot/alerts',
    resolvedFact: 'githubDependabotResolved',
    listing: 'Dependabot alerts',
    hint: 'the token needs Dependabot alerts: read',
    factsLabel: 'Dependabot alert facts',
  },
  {
    name: 'secret scanning',
    create: createGithubSecretScanningFactRetriever,
    id: 'githubSecretScanningFactRetriever',
    title: 'GitHub Secret Scanning',
    endpoint: '/secret-scanning/alerts',
    resolvedFact: 'githubSecretScanningResolved',
    listing: 'secret scanning alerts',
    hint: 'the token needs Secret scanning alerts: read',
    factsLabel: 'secret scanning alert facts',
  },
])(
  'the $name retriever',
  ({
    create,
    id,
    title,
    endpoint,
    resolvedFact,
    listing,
    hint,
    factsLabel,
  }) => {
    const retriever = (cache = mockServices.cache.mock()) => create({ cache });
    const run = async (ctx = context()) =>
      (await retriever().handler(ctx)) as TechInsightFact[];
    const unresolved = { [resolvedFact]: false };

    const githubWithAlerts = (body: unknown[]) =>
      mockGetRepo.mockImplementation(async (_repository, path = '') =>
        path.startsWith(`${endpoint}?`)
          ? { status: 200, body }
          : { status: 404 },
      );

    beforeEach(() => {
      mockGetRepo.mockReset();
      mockGetEntities.mockReset();
      mockGetEntities.mockResolvedValue({
        items: [component('a', 'org/a')],
      });
    });

    it('reports the facts of a readable repository against its component', async () => {
      githubWithAlerts([]);
      const [{ entity, facts }] = await run();
      expect(entity).toEqual({
        namespace: 'default',
        kind: 'Component',
        name: 'a',
      });
      expect(facts).toMatchObject({ [resolvedFact]: true });
    });

    describe('entities whose alerts cannot be read', () => {
      it('reports only the resolved flag for a component with no repository', async () => {
        mockGetEntities.mockResolvedValue({ items: [component('a')] });
        const [{ facts }] = await run();
        expect(facts).toEqual(unresolved);
        expect(mockGetRepo).not.toHaveBeenCalled();
      });

      it.each([403, 404])(
        'reports only the resolved flag, not skipped, when GitHub answers %i',
        async status => {
          mockGetRepo.mockResolvedValue({ status });
          const ctx = context();
          const [{ facts }] = await run(ctx);
          expect(facts).toEqual(unresolved);
          expect(ctx.logger.debug).toHaveBeenCalledWith(
            expect.stringContaining(
              `${listing} of org/a returned HTTP ${status}`,
            ),
          );
          expect(ctx.logger.debug).toHaveBeenCalledWith(
            expect.stringContaining(hint),
          );
          expect(ctx.logger.warn).not.toHaveBeenCalled();
        },
      );

      it('reports only the resolved flag when a later page is refused', async () => {
        mockGetRepo.mockImplementation(async (_repository, path = '') =>
          path.includes('after=')
            ? { status: 403 }
            : {
                status: 200,
                body: [{}],
                next: `https://api.github.com/repositories/1${endpoint}?after=2`,
              },
        );
        const [{ facts }] = await run();
        expect(facts).toEqual(unresolved);
      });

      it.each([
        ['answers 500', { status: 500 }, 'HTTP 500'],
        ['returns no list', { status: 200, body: {} }, 'returned no list'],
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
        githubWithAlerts([{}]);
        const ctx = context({});
        await expect(run(ctx)).resolves.toEqual([]);
        expect(mockGetRepo).not.toHaveBeenCalled();
        expect(ctx.logger.warn).toHaveBeenCalledTimes(1);
        expect(ctx.logger.warn).toHaveBeenCalledWith(
          expect.stringMatching(new RegExp(`github\\.com.*${factsLabel}`)),
        );
      });

      it('stops the run at a rate limit and remembers where', async () => {
        mockGetEntities.mockResolvedValue({
          items: [component('a', 'org/a'), component('b', 'org/b')],
        });
        githubWithAlerts([{}]);
        const answer = mockGetRepo.getMockImplementation()!;
        mockGetRepo.mockImplementation(async (repository, path = '') => {
          if (repository.name === 'b') {
            throw new GithubRateLimitError(403);
          }
          return answer(repository, path);
        });
        const cache = mockServices.cache.mock();
        const results = (await retriever(cache).handler(
          context(),
        )) as TechInsightFact[];
        expect(results.map(r => r.entity.name)).toEqual(['a']);
        expect(cache.set).toHaveBeenCalledWith(
          `${id}:cursor`,
          'component:default/b',
          expect.anything(),
        );
      });
    });

    describe('configuration', () => {
      it('registers for components at 0.1.0', () => {
        expect(retriever()).toMatchObject({
          id,
          version: '0.1.0',
          title,
          entityFilter: [{ kind: 'component' }],
        });
      });

      it('describes exactly the facts it reports', async () => {
        githubWithAlerts([]);
        const [{ facts }] = await run();
        expect(Object.keys(retriever().schema).sort()).toEqual(
          Object.keys(facts).sort(),
        );
      });
    });
  },
);
