import { ConfigReader } from '@backstage/config';
import type { Entity } from '@backstage/catalog-model';
import { mockServices } from '@backstage/backend-test-utils';
import type { FactRetrieverContext } from '@backstage-community/plugin-tech-insights-node';
import {
  cacheCursor,
  collectGithubFacts,
  type CollectionCursor,
  type GithubFactCollectorInput,
} from './collectGithubFacts';
import { GithubRateLimitError } from './githubApi';

const mockGetEntities = jest.fn();
jest.mock('@backstage/catalog-client', () => ({
  CatalogClient: jest.fn().mockImplementation(() => ({
    getEntities: mockGetEntities,
  })),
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

function sourced(name: string, location: string): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind: 'Component',
    metadata: {
      name,
      namespace: 'default',
      annotations: { 'backstage.io/source-location': `url:${location}` },
    },
  };
}

function context(config: object = {}): FactRetrieverContext {
  return {
    config: new ConfigReader(config),
    discovery: mockServices.discovery(),
    auth: mockServices.auth(),
    logger: mockServices.logger.mock(),
    entityFilter: [{ kind: 'component' }],
  } as unknown as FactRetrieverContext;
}

function memoryCursor(initial?: string) {
  let value = initial;
  const cursor: CollectionCursor = {
    get: jest.fn(async () => value),
    set: jest.fn(async ref => {
      value = ref;
    }),
  };
  return { cursor, current: () => value };
}

const names = (facts: { entity: { name: string } }[]) =>
  facts.map(f => f.entity.name);

describe('cacheCursor', () => {
  const setup = () => {
    const cache = mockServices.cache.mock();
    const logger = mockServices.logger.mock();
    return {
      cache,
      logger,
      cursor: cacheCursor(cache, logger, 'retriever:key'),
    };
  };

  it('reads and stores the entity under the given key', async () => {
    const { cache, cursor } = setup();
    cache.get.mockResolvedValue('component:default/a');
    await expect(cursor.get()).resolves.toBe('component:default/a');
    expect(cache.get).toHaveBeenCalledWith('retriever:key');

    await cursor.set('component:default/b');
    expect(cache.set).toHaveBeenCalledWith(
      'retriever:key',
      'component:default/b',
      { ttl: { days: 30 } },
    );
  });

  it('forgets the entity when the run finished', async () => {
    const { cache, cursor } = setup();
    await cursor.set(undefined);
    expect(cache.delete).toHaveBeenCalledWith('retriever:key');
    expect(cache.set).not.toHaveBeenCalled();
  });

  it('starts from the first entity when the cache cannot be read', async () => {
    const { cache, logger, cursor } = setup();
    cache.get.mockRejectedValue(new Error('cache down'));
    await expect(cursor.get()).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('cache down'),
    );
  });

  it('carries on when the cache cannot be written', async () => {
    const { cache, logger, cursor } = setup();
    cache.set.mockRejectedValue(new Error('cache down'));
    await expect(cursor.set('component:default/a')).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('cache down'),
    );
  });
});

describe('collectGithubFacts', () => {
  beforeEach(() => mockGetEntities.mockReset());

  it('resumes where a rate limit stopped the previous run', async () => {
    mockGetEntities.mockResolvedValue({
      items: [
        component('c', 'org/c'),
        component('a', 'org/a'),
        component('b', 'org/b'),
      ],
    });
    const { cursor, current } = memoryCursor();
    let limited = true;
    const collect = jest.fn(async ({ entity }: { entity: Entity }) => {
      if (entity.metadata.name === 'b' && limited) {
        throw new GithubRateLimitError(429);
      }
      return { githubIsArchived: false };
    });

    const first = await collectGithubFacts(context(), collect, { cursor });
    expect(names(first)).toEqual(['a']);
    expect(current()).toBe('component:default/b');

    limited = false;
    const second = await collectGithubFacts(context(), collect, { cursor });
    expect(names(second)).toEqual(['b', 'c', 'a']);
    expect(current()).toBeUndefined();
  });

  it('starts from the next entity when the cursor entity is gone', async () => {
    mockGetEntities.mockResolvedValue({
      items: [component('a', 'org/a'), component('c', 'org/c')],
    });
    const { cursor } = memoryCursor('component:default/b');

    const facts = await collectGithubFacts(
      context(),
      async () => ({ githubIsArchived: false }),
      { cursor },
    );
    expect(names(facts)).toEqual(['c', 'a']);
  });

  it('reports an entity without a repository as unresolved', async () => {
    mockGetEntities.mockResolvedValue({ items: [component('image-only')] });
    const facts = await collectGithubFacts(context(), jest.fn(), {
      unresolvedFacts: { githubRepositoryResolved: false },
    });
    expect(facts[0].facts).toEqual({ githubRepositoryResolved: false });
  });

  it('keeps going past an entity whose collection fails', async () => {
    mockGetEntities.mockResolvedValue({
      items: [component('a', 'org/a'), component('b', 'org/b')],
    });
    const facts = await collectGithubFacts(context(), async ({ entity }) => {
      if (entity.metadata.name === 'a') throw new Error('HTTP 500');
      return { githubIsArchived: false };
    });
    expect(names(facts)).toEqual(['b']);
  });

  describe('with requiresCredentials', () => {
    const requiresCredentials = { facts: 'Dependabot alert facts' };
    const github = (...hosts: object[]) => ({
      integrations: { github: hosts },
    });
    const GHE = {
      host: 'ghe.example.com',
      apiBaseUrl: 'https://ghe.example.com/api/v3',
    };
    const APP = {
      appId: 1,
      clientId: 'client',
      clientSecret: 'secret',
      privateKey: 'key',
    };

    it.each([
      ['no github.com entry', {}],
      ['no token', github({ host: 'github.com' })],
      ['a blank token', github({ host: 'github.com', token: '  ' })],
      ['an empty apps list', github({ host: 'github.com', apps: [] })],
    ])(
      'collects nothing and warns once for a host with %s',
      async (_name, config) => {
        mockGetEntities.mockResolvedValue({
          items: [
            component('a', 'org/a'),
            component('b', 'org/b'),
            component('c', 'org/c'),
          ],
        });
        const ctx = context(config);
        const collect = jest.fn();

        const facts = await collectGithubFacts(ctx, collect, {
          unresolvedFacts: { githubDependabotResolved: false },
          requiresCredentials,
        });

        expect(facts).toEqual([]);
        expect(collect).not.toHaveBeenCalled();
        expect(ctx.logger.warn).toHaveBeenCalledTimes(1);
        expect(ctx.logger.warn).toHaveBeenCalledWith(
          expect.stringContaining('GitHub host github.com'),
        );
        expect(ctx.logger.warn).toHaveBeenCalledWith(
          expect.stringContaining('Dependabot alert facts are left out'),
        );
        expect(ctx.logger.warn).toHaveBeenCalledWith(
          expect.stringContaining('token or a GitHub App'),
        );
      },
    );

    it.each([
      ['a token', github({ host: 'github.com', token: 'token' })],
      ['a GitHub App', github({ host: 'github.com', apps: [APP] })],
    ])('collects as usual for a host with %s', async (_name, config) => {
      mockGetEntities.mockResolvedValue({
        items: [component('a', 'org/a'), component('b', 'org/b')],
      });
      const ctx = context(config);

      const facts = await collectGithubFacts(
        ctx,
        async () => ({ githubDependabotResolved: true }),
        { requiresCredentials },
      );

      expect(names(facts)).toEqual(['a', 'b']);
      expect(ctx.logger.warn).not.toHaveBeenCalled();
    });

    it('collects only the repositories on hosts with credentials', async () => {
      mockGetEntities.mockResolvedValue({
        items: [
          component('a', 'org/a'),
          sourced('b', 'https://ghe.example.com/org/b'),
          component('c', 'org/c'),
          sourced('d', 'https://ghe.example.com/org/d'),
        ],
      });
      const ctx = context(
        github({ host: 'github.com' }, { ...GHE, token: 'token' }),
      );
      const collect = jest.fn(async (_input: GithubFactCollectorInput) => ({
        githubDependabotResolved: true,
      }));

      const facts = await collectGithubFacts(ctx, collect, {
        requiresCredentials,
      });

      expect(names(facts)).toEqual(['b', 'd']);
      expect(
        collect.mock.calls.map(([{ repository }]) => repository.host),
      ).toEqual(['ghe.example.com', 'ghe.example.com']);
      expect(ctx.logger.warn).toHaveBeenCalledTimes(1);
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('GitHub host github.com'),
      );
    });

    it('warns once for each host without credentials', async () => {
      mockGetEntities.mockResolvedValue({
        items: [
          component('a', 'org/a'),
          sourced('b', 'https://ghe.example.com/org/b'),
          component('c', 'org/c'),
          sourced('d', 'https://ghe.example.com/org/d'),
        ],
      });
      const ctx = context(github({ host: 'github.com' }, GHE));

      await collectGithubFacts(ctx, jest.fn(), { requiresCredentials });

      expect(ctx.logger.warn).toHaveBeenCalledTimes(2);
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('GitHub host github.com'),
      );
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('GitHub host ghe.example.com'),
      );
    });

    it('warns again on the next run', async () => {
      mockGetEntities.mockResolvedValue({ items: [component('a', 'org/a')] });
      const ctx = context();

      await collectGithubFacts(ctx, jest.fn(), { requiresCredentials });
      await collectGithubFacts(ctx, jest.fn(), { requiresCredentials });

      expect(ctx.logger.warn).toHaveBeenCalledTimes(2);
    });

    it('still reports an entity without a repository as unresolved', async () => {
      mockGetEntities.mockResolvedValue({ items: [component('image-only')] });
      const facts = await collectGithubFacts(context(), jest.fn(), {
        unresolvedFacts: { githubDependabotResolved: false },
        requiresCredentials,
      });
      expect(facts[0].facts).toEqual({ githubDependabotResolved: false });
    });
  });
});
