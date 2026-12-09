import { ConfigReader } from '@backstage/config';
import type { Entity } from '@backstage/catalog-model';
import { mockServices } from '@backstage/backend-test-utils';
import type {
  FactRetrieverContext,
  TechInsightFact,
} from '@backstage-community/plugin-tech-insights-node';
import type { DependabotAlert } from './dependabotFacts';
import { createGithubDependabotFactRetriever } from './githubDependabotFactRetriever';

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

const context = () =>
  ({
    config: new ConfigReader({
      integrations: { github: [{ host: 'github.com', token: 'token' }] },
    }),
    discovery: mockServices.discovery(),
    auth: mockServices.auth(),
    logger: mockServices.logger.mock(),
    entityFilter: [{ kind: 'component' }],
  } as unknown as FactRetrieverContext);

const alerts = (severity: string | null, count: number) =>
  Array.from({ length: count }, () => ({
    security_advisory: { severity },
  }));

/**
 * Answers the Dependabot listing as GitHub documents it: pages by cursor only,
 * with the next cursor in the `Link` header and no `page` parameter. Any other
 * path answers 404, so the retriever must not need it.
 */
function githubWithDependabotAlerts(open: DependabotAlert[]) {
  mockGetRepo.mockImplementation(async (_repository, path = '') => {
    if (!path.startsWith('/dependabot/alerts?')) {
      return { status: 404 };
    }
    const query = new URLSearchParams(path.split('?')[1]);
    if (query.get('state') !== 'open' || query.has('page')) {
      return { status: 400 };
    }
    const perPage = Number(query.get('per_page'));
    const after = query.get('after');
    const start = after ? Number(Buffer.from(after, 'base64').toString()) : 0;
    const end = start + perPage;
    const next = new URLSearchParams(query);
    next.set('after', Buffer.from(String(end)).toString('base64'));
    return {
      status: 200,
      body: open.slice(start, end),
      ...(end < open.length
        ? {
            next: `https://api.github.com/repositories/1/dependabot/alerts?${next}`,
          }
        : {}),
    };
  });
}

const alertRequests = () =>
  mockGetRepo.mock.calls
    .map(([, path]) => String(path))
    .filter(path => path.startsWith('/dependabot/alerts'));

describe('createGithubDependabotFactRetriever', () => {
  const retriever = () =>
    createGithubDependabotFactRetriever({ cache: mockServices.cache.mock() });
  const run = async () =>
    (await retriever().handler(context())) as TechInsightFact[];

  beforeEach(() => {
    mockGetRepo.mockReset();
    mockGetEntities.mockReset();
    mockGetEntities.mockResolvedValue({
      items: [component('a', 'org/a')],
    });
  });

  describe('counts', () => {
    it('counts open alerts by advisory severity', async () => {
      githubWithDependabotAlerts([
        ...alerts('critical', 2),
        ...alerts('high', 3),
        ...alerts('medium', 4),
        ...alerts('low', 1),
      ]);
      const [{ facts }] = await run();
      expect(facts).toEqual({
        githubDependabotResolved: true,
        githubDependabotOpenCriticalAlertCount: 2,
        githubDependabotOpenHighAlertCount: 3,
        githubDependabotOpenAlertCount: 10,
      });
    });

    it('counts more than 100 alerts across pages by cursor', async () => {
      githubWithDependabotAlerts([
        ...alerts('high', 150),
        ...alerts('critical', 70),
        ...alerts('low', 5),
      ]);
      const [{ facts }] = await run();
      expect(facts).toEqual({
        githubDependabotResolved: true,
        githubDependabotOpenCriticalAlertCount: 70,
        githubDependabotOpenHighAlertCount: 150,
        githubDependabotOpenAlertCount: 225,
      });
      expect(alertRequests()).toHaveLength(3);
      expect(alertRequests()[0]).toBe(
        '/dependabot/alerts?state=open&per_page=100',
      );
      alertRequests()
        .slice(1)
        .forEach(path => expect(path).toContain('after='));
    });

    it('reports real zeros for a repository with no open alerts', async () => {
      githubWithDependabotAlerts([]);
      const [{ facts }] = await run();
      expect(facts).toEqual({
        githubDependabotResolved: true,
        githubDependabotOpenCriticalAlertCount: 0,
        githubDependabotOpenHighAlertCount: 0,
        githubDependabotOpenAlertCount: 0,
      });
    });

    it('counts an alert without an advisory severity in the total only', async () => {
      githubWithDependabotAlerts([...alerts(null, 2), {}]);
      const [{ facts }] = await run();
      expect(facts).toMatchObject({
        githubDependabotOpenCriticalAlertCount: 0,
        githubDependabotOpenHighAlertCount: 0,
        githubDependabotOpenAlertCount: 3,
      });
    });

    it('reads the repository, not a branch', async () => {
      githubWithDependabotAlerts([]);
      await run();
      expect(mockGetRepo).toHaveBeenCalledTimes(1);
      expect(alertRequests()[0]).not.toMatch(/ref=|branch/);
    });
  });

  it('says its facts describe the repository, not a branch', () => {
    Object.entries(retriever().schema)
      .filter(([name]) => name.endsWith('Count'))
      .forEach(([, { description }]) =>
        expect(description).toContain('not to a branch'),
      );
  });
});
