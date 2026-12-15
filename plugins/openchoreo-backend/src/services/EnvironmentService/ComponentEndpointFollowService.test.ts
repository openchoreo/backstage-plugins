import { mockServices } from '@backstage/backend-test-utils';
import { ConflictError, NotFoundError } from '@backstage/errors';
import { createOkResponse } from '@openchoreo/test-utils';
import { ComponentEndpointFollowService } from './ComponentEndpointFollowService';

const mockGET = jest.fn();
const mockPUT = jest.fn();
const mockDELETE = jest.fn();
/** The workload endpoints of each component release the API serves. */
let releases: Record<string, string[]> = {};
/**
 * The workload endpoints each EndpointRelease's backends route to, as the
 * API serves them; one not listed can't be read.
 */
let endpointReleases: Record<string, string[]> = {};

jest.mock('@openchoreo/openchoreo-client-node', () => ({
  ...jest.requireActual('@openchoreo/openchoreo-client-node'),
  createOpenChoreoApiClient: jest.fn(() => ({
    GET: mockGET,
    PUT: mockPUT,
    DELETE: mockDELETE,
  })),
  fetchAllPages: jest.fn((fetchPage: (cursor?: string) => Promise<any>) =>
    fetchPage(undefined).then((page: any) => page.items),
  ),
}));

const component = {
  componentName: 'orders',
  projectName: 'shop',
  namespaceName: 'acme',
};

function endpoint(
  name: string,
  overrides: {
    releaseLineName?: string;
    componentName?: string | null;
    autoDeploy?: boolean;
    latestRelease?: string | null;
    /** Workload endpoints its backends on the owning line route to. */
    backends?: string[];
    /** Marked deleted with its workload endpoint. */
    deleted?: boolean;
  } = {},
) {
  return {
    metadata: {
      name,
      ...(overrides.deleted && {
        annotations: { 'openchoreo.dev/deleted': 'true' },
      }),
    },
    spec: {
      owner: {
        projectName: 'shop',
        ...(overrides.componentName !== null && {
          componentName: overrides.componentName ?? 'orders',
        }),
        ...(overrides.releaseLineName && {
          releaseLineName: overrides.releaseLineName,
        }),
      },
      autoDeploy: overrides.autoDeploy ?? false,
      ...(overrides.backends && {
        backendRefs: overrides.backends.map(workloadEndpoint => ({
          name: workloadEndpoint,
          kind: 'Component',
          component: {
            name: 'orders',
            endpoint: workloadEndpoint,
            ...(overrides.releaseLineName && {
              releaseLine: overrides.releaseLineName,
            }),
          },
        })),
      }),
    },
    status:
      overrides.latestRelease === null
        ? {}
        : { latestRelease: { name: overrides.latestRelease ?? `${name}-r2` } },
  };
}

function binding(endpointName: string, environment: string, release: string) {
  return {
    metadata: { name: `${endpointName}-${environment}` },
    spec: {
      owner: { projectName: 'shop', endpointName },
      environment,
      endpointRelease: release,
    },
  };
}

/** Serves the Endpoints and their bindings, as the API lists them. */
function serve(
  endpoints: unknown[] | (() => unknown[]),
  bindings: ReturnType<typeof binding>[] = [],
) {
  mockGET.mockImplementation((path: string, options: any) => {
    if (path.endsWith('/endpoints')) {
      const items = typeof endpoints === 'function' ? endpoints() : endpoints;
      return Promise.resolve(createOkResponse({ items }));
    }
    if (path.endsWith('/endpointreleasebindings')) {
      const name = options.params.query.endpoint;
      return Promise.resolve(
        createOkResponse({
          items: bindings.filter(b => b.spec.owner.endpointName === name),
        }),
      );
    }
    if (path.endsWith('/endpointreleases/{endpointReleaseName}')) {
      const name = options.params.path.endpointReleaseName;
      return Promise.resolve(
        endpointReleases[name]
          ? createOkResponse({
              spec: {
                backendRefs: endpointReleases[name].map(workloadEndpoint => ({
                  name: workloadEndpoint,
                  kind: 'Component',
                  component: { name: 'orders', endpoint: workloadEndpoint },
                })),
              },
            })
          : { error: { message: 'not found' }, response: { status: 404 } },
      );
    }
    if (path.endsWith('/componentreleases/{componentReleaseName}')) {
      const name = options.params.path.componentReleaseName;
      return Promise.resolve(
        releases[name]
          ? createOkResponse({
              spec: {
                workload: {
                  endpoints: Object.fromEntries(
                    releases[name].map(e => [e, { port: 8080 }]),
                  ),
                },
              },
            })
          : { error: { message: 'not found' }, response: { status: 404 } },
      );
    }
    if (path.endsWith('/releasebindings/{releaseBindingName}')) {
      return Promise.resolve(
        createOkResponse({ spec: { environment: 'staging' } }),
      );
    }
    throw new Error(`unexpected GET ${path}`);
  });
}

function fakeWriter() {
  return {
    updateEndpointReleaseBinding: jest.fn().mockResolvedValue({}),
    deleteEndpointReleaseBinding: jest.fn().mockResolvedValue({}),
  };
}

function createService(writer = fakeWriter()) {
  return {
    writer,
    service: new ComponentEndpointFollowService(
      mockServices.logger.mock(),
      'http://api',
      writer,
      { releaseWaitMs: 50, pollMs: 10 },
    ),
  };
}

describe('ComponentEndpointFollowService', () => {
  beforeEach(() => {
    mockGET.mockReset();
    mockPUT.mockReset();
    mockDELETE.mockReset();
    mockDELETE.mockResolvedValue({ response: { ok: true, status: 200 } });
    releases = {};
    endpointReleases = {};
  });

  describe('Endpoints whose workload endpoint the release lacks (F19)', () => {
    it('unbinds them on a deploy, auto-deploying or not, and binds the rest', async () => {
      releases = { 'orders-r3': ['http'] };
      serve([
        endpoint('orders-http', { backends: ['http'] }),
        endpoint('orders-grpc', { backends: ['grpc'] }),
        endpoint('orders-auto-grpc', { backends: ['grpc'], autoDeploy: true }),
      ]);
      const { service, writer } = createService();

      const result = await service.follow(
        {
          ...component,
          environment: 'dev',
          action: 'deploy',
          componentRelease: 'orders-r3',
        },
        'token',
      );

      expect(result).toEqual({
        bound: [{ endpoint: 'orders-http', releaseName: 'orders-http-r2' }],
        removed: ['orders-grpc', 'orders-auto-grpc'],
        skipped: [],
        failed: [],
      });
      expect(writer.deleteEndpointReleaseBinding).toHaveBeenCalledWith(
        {
          endpointName: 'orders-grpc',
          projectName: 'shop',
          namespaceName: 'acme',
          environment: 'dev',
        },
        'token',
      );
    });

    it('unbinds them on a promote even without a source binding, and lets the promotion through', async () => {
      releases = { 'orders-r3': ['http'] };
      serve(
        [
          endpoint('orders-http', { backends: ['http'] }),
          endpoint('orders-grpc', { backends: ['grpc'] }),
        ],
        [binding('orders-http', 'dev', 'orders-http-r1')],
      );
      const { service, writer } = createService();
      const request = {
        ...component,
        environment: 'staging',
        sourceEnvironment: 'dev',
        componentRelease: 'orders-r3',
      };

      await expect(
        service.checkPromotion(request, 'token'),
      ).resolves.toBeUndefined();
      const result = await service.follow(
        { ...request, action: 'promote' },
        'token',
      );

      expect(result.bound).toEqual([
        { endpoint: 'orders-http', releaseName: 'orders-http-r1' },
      ]);
      expect(result.removed).toEqual(['orders-grpc']);
      expect(writer.deleteEndpointReleaseBinding).toHaveBeenCalledWith(
        expect.objectContaining({
          endpointName: 'orders-grpc',
          environment: 'staging',
        }),
        'token',
      );
    });

    it('rebinds an Endpoint once a release with its workload endpoint is deployed again', async () => {
      releases = { 'orders-r2': ['http', 'grpc'] };
      serve([endpoint('orders-grpc', { backends: ['grpc'] })]);
      const { service } = createService();

      const result = await service.follow(
        {
          ...component,
          environment: 'dev',
          action: 'deploy',
          componentRelease: 'orders-r2',
        },
        'token',
      );

      expect(result.bound).toEqual([
        { endpoint: 'orders-grpc', releaseName: 'orders-grpc-r2' },
      ]);
    });

    it("binds as before when the component release can't be read", async () => {
      serve([endpoint('orders-grpc', { backends: ['grpc'] })]);
      const { service } = createService();

      const result = await service.follow(
        {
          ...component,
          environment: 'dev',
          action: 'deploy',
          componentRelease: 'missing',
        },
        'token',
      );

      expect(result.bound).toHaveLength(1);
      expect(result.removed).toEqual([]);
    });

    it('counts only backends on the deployed line', async () => {
      releases = { 'orders-canary-r1': ['grpc'] };
      // A canary line's Endpoint routing to its own grpc, which the line's
      // release still has.
      serve([
        endpoint('orders-canary-grpc', {
          releaseLineName: 'canary',
          backends: ['grpc'],
        }),
      ]);
      const { service } = createService();

      const result = await service.follow(
        {
          ...component,
          releaseLine: 'canary',
          environment: 'dev',
          action: 'deploy',
          componentRelease: 'orders-canary-r1',
        },
        'token',
      );

      expect(result.bound).toHaveLength(1);
    });
  });

  describe('a workload endpoint renamed since the source release', () => {
    // The Endpoint now routes to `web`; staging still runs the component
    // release and Endpoint release from before the rename, both on `http`.
    const promotion = {
      ...component,
      environment: 'prod',
      sourceEnvironment: 'staging',
    };

    it('keeps the Endpoint when the older component release is promoted', async () => {
      releases = { 'orders-r1': ['http'] };
      endpointReleases = { 'orders-api-r1': ['http'] };
      serve(
        [endpoint('orders-api', { backends: ['web'] })],
        [binding('orders-api', 'staging', 'orders-api-r1')],
      );
      const { service, writer } = createService();
      const request = { ...promotion, componentRelease: 'orders-r1' };

      await expect(
        service.checkPromotion(request, 'token'),
      ).resolves.toBeUndefined();
      const result = await service.follow(
        { ...request, action: 'promote' },
        'token',
      );

      expect(result.bound).toEqual([
        { endpoint: 'orders-api', releaseName: 'orders-api-r1' },
      ]);
      expect(result.removed).toEqual([]);
      expect(writer.deleteEndpointReleaseBinding).not.toHaveBeenCalled();
    });

    it('moves the renamed Endpoint with the component release that has the new name', async () => {
      releases = { 'orders-r2': ['web'] };
      endpointReleases = { 'orders-api-r2': ['web'] };
      serve(
        [endpoint('orders-api', { backends: ['web'] })],
        [binding('orders-api', 'staging', 'orders-api-r2')],
      );
      const { service } = createService();

      const result = await service.follow(
        { ...promotion, action: 'promote', componentRelease: 'orders-r2' },
        'token',
      );

      expect(result.bound).toEqual([
        { endpoint: 'orders-api', releaseName: 'orders-api-r2' },
      ]);
    });

    it("unbinds the Endpoint when the source release's workload endpoint isn't in the promoted release", async () => {
      releases = { 'orders-r3': ['web'] };
      endpointReleases = { 'orders-api-r1': ['http'] };
      serve(
        [endpoint('orders-api', { backends: ['web'] })],
        [binding('orders-api', 'staging', 'orders-api-r1')],
      );
      const { service } = createService();
      const request = { ...promotion, componentRelease: 'orders-r3' };

      await expect(
        service.checkPromotion(request, 'token'),
      ).resolves.toBeUndefined();
      const result = await service.follow(
        { ...request, action: 'promote' },
        'token',
      );

      expect(result.bound).toEqual([]);
      expect(result.removed).toEqual(['orders-api']);
    });

    it("uses the Endpoint's current backends when its source release can't be read", async () => {
      releases = { 'orders-r1': ['http'] };
      serve(
        [endpoint('orders-api', { backends: ['http'] })],
        [binding('orders-api', 'staging', 'orders-api-r1')],
      );
      const { service } = createService();

      const result = await service.follow(
        { ...promotion, action: 'promote', componentRelease: 'orders-r1' },
        'token',
      );

      expect(result.bound).toEqual([
        { endpoint: 'orders-api', releaseName: 'orders-api-r1' },
      ]);
      expect(result.removed).toEqual([]);
    });
  });

  describe('retire', () => {
    it('marks the Endpoint deleted, turns off auto deploy and unbinds the environment given', async () => {
      serve(
        [endpoint('orders-grpc', { backends: ['grpc'], autoDeploy: true })],
        [binding('orders-grpc', 'staging', 'orders-grpc-r1')],
      );
      mockPUT.mockResolvedValue(createOkResponse({}));
      const { service, writer } = createService();

      const result = await service.retire(
        { ...component, endpointName: 'orders-grpc', environment: 'dev' },
        'token',
      );

      expect(mockPUT).toHaveBeenCalledWith(
        '/api/v1/namespaces/{namespaceName}/endpoints/{endpointName}',
        expect.objectContaining({
          body: expect.objectContaining({
            metadata: expect.objectContaining({
              annotations: { 'openchoreo.dev/deleted': 'true' },
            }),
            spec: expect.objectContaining({ autoDeploy: false }),
          }),
        }),
      );
      expect(writer.deleteEndpointReleaseBinding).toHaveBeenCalledWith(
        expect.objectContaining({
          endpointName: 'orders-grpc',
          environment: 'dev',
        }),
        'token',
      );
      expect(result.removed).toEqual(['orders-grpc']);
      // Still bound in staging, so it stays until staging is promoted.
      expect(mockDELETE).not.toHaveBeenCalled();
    });

    it('deletes the Endpoint once it is bound nowhere', async () => {
      serve([endpoint('orders-grpc', { backends: ['grpc'] })]);
      mockPUT.mockResolvedValue(createOkResponse({}));
      const { service } = createService();

      const result = await service.retire(
        { ...component, endpointName: 'orders-grpc', environment: 'dev' },
        'token',
      );

      expect(mockDELETE).toHaveBeenCalledWith(
        '/api/v1/namespaces/{namespaceName}/endpoints/{endpointName}',
        {
          params: {
            path: { namespaceName: 'acme', endpointName: 'orders-grpc' },
          },
        },
      );
      expect(result.failed).toEqual([]);
    });

    it('unbinds nothing without an environment', async () => {
      serve(
        [endpoint('orders-grpc', { backends: ['grpc'] })],
        [binding('orders-grpc', 'dev', 'orders-grpc-r1')],
      );
      mockPUT.mockResolvedValue(createOkResponse({}));
      const { service, writer } = createService();

      const result = await service.retire(
        { ...component, endpointName: 'orders-grpc' },
        'token',
      );

      expect(mockPUT).toHaveBeenCalled();
      expect(writer.deleteEndpointReleaseBinding).not.toHaveBeenCalled();
      expect(mockDELETE).not.toHaveBeenCalled();
      expect(result.removed).toEqual([]);
    });

    it("refuses an Endpoint the component's line doesn't own", async () => {
      serve([endpoint('shared', { componentName: null })]);
      const { service } = createService();

      await expect(
        service.retire({ ...component, endpointName: 'shared' }, 'token'),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('Endpoints marked deleted', () => {
    it('unbinds one on a promote, without blocking it, and deletes it once bound nowhere', async () => {
      releases = { 'orders-r3': ['grpc'] };
      serve(
        [
          endpoint('orders-api', { backends: ['grpc'] }),
          endpoint('orders-grpc', { backends: ['grpc'], deleted: true }),
        ],
        [binding('orders-api', 'dev', 'orders-api-r1')],
      );
      const { service, writer } = createService();
      const request = {
        ...component,
        environment: 'staging',
        sourceEnvironment: 'dev',
        componentRelease: 'orders-r3',
      };

      await expect(
        service.checkPromotion(request, 'token'),
      ).resolves.toBeUndefined();
      const result = await service.follow(
        { ...request, action: 'promote' },
        'token',
      );

      expect(result.bound).toEqual([
        { endpoint: 'orders-api', releaseName: 'orders-api-r1' },
      ]);
      expect(result.removed).toEqual(['orders-grpc']);
      expect(writer.deleteEndpointReleaseBinding).toHaveBeenCalledWith(
        expect.objectContaining({
          endpointName: 'orders-grpc',
          environment: 'staging',
        }),
        'token',
      );
      expect(mockDELETE).toHaveBeenCalledTimes(1);
      expect(mockDELETE.mock.calls[0][1].params.path.endpointName).toBe(
        'orders-grpc',
      );
    });

    it('keeps one that is still bound in another environment', async () => {
      serve(
        [endpoint('orders-grpc', { backends: ['grpc'], deleted: true })],
        [binding('orders-grpc', 'prod', 'orders-grpc-r1')],
      );
      const { service } = createService();

      await service.follow(
        { ...component, environment: 'dev', action: 'deploy' },
        'token',
      );

      expect(mockDELETE).not.toHaveBeenCalled();
    });

    it("reports one that couldn't be deleted", async () => {
      serve([endpoint('orders-grpc', { backends: ['grpc'], deleted: true })]);
      mockDELETE.mockResolvedValue({
        error: { message: 'forbidden' },
        response: { ok: false, status: 403 },
      });
      const { service } = createService();

      const result = await service.follow(
        { ...component, environment: 'dev', action: 'deploy' },
        'token',
      );

      expect(result.failed).toEqual([
        expect.objectContaining({ endpoint: 'orders-grpc' }),
      ]);
    });
  });

  describe('follow', () => {
    it("binds the line's own Endpoints to their latest release on a deploy, leaving auto-deploying ones to the controller", async () => {
      serve([
        endpoint('orders-api'),
        endpoint('orders-auto', { autoDeploy: true }),
        endpoint('orders-canary-api', { releaseLineName: 'canary' }),
        endpoint('shared', { componentName: null }),
      ]);
      const { service, writer } = createService();

      const result = await service.follow(
        { ...component, environment: 'dev', action: 'deploy' },
        'token',
      );

      expect(writer.updateEndpointReleaseBinding).toHaveBeenCalledTimes(1);
      expect(writer.updateEndpointReleaseBinding).toHaveBeenCalledWith(
        {
          endpointName: 'orders-api',
          projectName: 'shop',
          namespaceName: 'acme',
          environment: 'dev',
          releaseName: 'orders-api-r2',
        },
        'token',
      );
      expect(result).toEqual({
        bound: [{ endpoint: 'orders-api', releaseName: 'orders-api-r2' }],
        removed: [],
        skipped: ['orders-auto'],
        failed: [],
      });
    });

    it('moves the release each Endpoint has in the source environment on a promote', async () => {
      serve(
        [endpoint('orders-api'), endpoint('orders-auto', { autoDeploy: true })],
        [
          binding('orders-api', 'dev', 'orders-api-r1'),
          binding('orders-auto', 'dev', 'orders-auto-r1'),
        ],
      );
      const { service } = createService();

      const result = await service.follow(
        {
          ...component,
          environment: 'staging',
          action: 'promote',
          sourceEnvironment: 'dev',
        },
        'token',
      );

      // Auto deploy covers only the first environment, so it's bound too.
      expect(result.bound).toEqual([
        { endpoint: 'orders-api', releaseName: 'orders-api-r1' },
        { endpoint: 'orders-auto', releaseName: 'orders-auto-r1' },
      ]);
    });

    it('reports, rather than binding its latest release, an Endpoint whose source binding went away after the check', async () => {
      serve([endpoint('orders-api')]);
      const { service, writer } = createService();

      const result = await service.follow(
        {
          ...component,
          environment: 'staging',
          action: 'promote',
          sourceEnvironment: 'dev',
        },
        'token',
      );

      expect(writer.updateEndpointReleaseBinding).not.toHaveBeenCalled();
      expect(result.failed).toEqual([
        { endpoint: 'orders-api', reason: "it isn't deployed in dev" },
      ]);
    });

    it("follows only the promoted release line's Endpoints", async () => {
      serve(
        [
          endpoint('orders-api'),
          endpoint('orders-canary-api', { releaseLineName: 'canary' }),
        ],
        [binding('orders-canary-api', 'dev', 'orders-canary-api-r1')],
      );
      const { service } = createService();

      const result = await service.follow(
        {
          ...component,
          releaseLine: 'canary',
          environment: 'staging',
          action: 'promote',
          sourceEnvironment: 'dev',
        },
        'token',
      );

      expect(result.bound.map(b => b.endpoint)).toEqual(['orders-canary-api']);
    });

    it('waits briefly for a new Endpoint to get its first release', async () => {
      let calls = 0;
      serve(() => {
        calls += 1;
        return [
          endpoint('orders-api', {
            latestRelease: calls < 3 ? null : 'orders-api-r1',
          }),
        ];
      });
      const { service } = createService();

      const result = await service.follow(
        { ...component, environment: 'dev', action: 'deploy' },
        'token',
      );

      expect(result.bound).toEqual([
        { endpoint: 'orders-api', releaseName: 'orders-api-r1' },
      ]);
    });

    it('reports an Endpoint still without a release, and one that fails to bind, without throwing', async () => {
      serve([
        endpoint('orders-new', { latestRelease: null }),
        endpoint('orders-api'),
      ]);
      const writer = fakeWriter();
      writer.updateEndpointReleaseBinding.mockRejectedValue(
        new Error('forbidden'),
      );
      const { service } = createService(writer);

      const result = await service.follow(
        { ...component, environment: 'dev', action: 'deploy' },
        'token',
      );

      expect(result.bound).toEqual([]);
      expect(result.failed).toEqual([
        { endpoint: 'orders-new', reason: 'it has no release yet' },
        { endpoint: 'orders-api', reason: 'forbidden' },
      ]);
    });

    it('does nothing for a component that owns no Endpoints', async () => {
      serve([endpoint('shared', { componentName: 'other' })]);
      const { service, writer } = createService();

      const result = await service.follow(
        { ...component, environment: 'dev', action: 'deploy' },
        'token',
      );

      expect(writer.updateEndpointReleaseBinding).not.toHaveBeenCalled();
      expect(result).toEqual({
        bound: [],
        removed: [],
        skipped: [],
        failed: [],
      });
    });
  });

  describe('checkPromotion', () => {
    const promotion = {
      ...component,
      environment: 'staging',
      sourceEnvironment: 'dev',
    };

    it('passes when every Endpoint the line owns is deployed in the source', async () => {
      serve(
        [endpoint('orders-api'), endpoint('orders-auto', { autoDeploy: true })],
        [
          binding('orders-api', 'dev', 'orders-api-r1'),
          binding('orders-auto', 'dev', 'orders-auto-r1'),
        ],
      );
      const { service } = createService();

      await expect(
        service.checkPromotion(promotion, 'token'),
      ).resolves.toBeUndefined();
    });

    it('passes when the line owns no Endpoints', async () => {
      serve([endpoint('shared', { componentName: null })]);
      const { service } = createService();

      await expect(
        service.checkPromotion(promotion, 'token'),
      ).resolves.toBeUndefined();
    });

    it('rejects, naming them all, when Endpoints (auto-deploying ones too) are not deployed in the source', async () => {
      serve(
        [
          endpoint('orders-api'),
          endpoint('orders-web'),
          endpoint('orders-auto', { autoDeploy: true }),
        ],
        [
          binding('orders-web', 'dev', 'orders-web-r1'),
          // Bound elsewhere, not in the source.
          binding('orders-api', 'staging', 'orders-api-r1'),
        ],
      );
      const { service, writer } = createService();

      const check = service.checkPromotion(promotion, 'token');

      await expect(check).rejects.toBeInstanceOf(ConflictError);
      await expect(check).rejects.toThrow(
        "Can't promote orders to staging: Endpoints orders-api and orders-auto aren't deployed in dev.",
      );
      expect(writer.updateEndpointReleaseBinding).not.toHaveBeenCalled();
    });

    it("checks only the promoted release line's Endpoints", async () => {
      serve(
        [
          endpoint('orders-api'),
          endpoint('orders-canary-api', { releaseLineName: 'canary' }),
        ],
        [binding('orders-canary-api', 'dev', 'orders-canary-api-r1')],
      );
      const { service } = createService();

      await expect(
        service.checkPromotion(
          { ...promotion, releaseLine: 'canary' },
          'token',
        ),
      ).resolves.toBeUndefined();
    });

    it("fails closed when the bindings can't be read", async () => {
      serve([endpoint('orders-api')]);
      const fallback = mockGET.getMockImplementation()!;
      mockGET.mockImplementation((path: string, options: any) =>
        path.endsWith('/endpointreleasebindings')
          ? Promise.reject(new Error('forbidden'))
          : fallback(path, options),
      );
      const { service } = createService();

      await expect(service.checkPromotion(promotion, 'token')).rejects.toThrow(
        'forbidden',
      );
    });
  });

  describe('remove', () => {
    it("deletes the line's Endpoint bindings in the environment, skipping ones not bound there", async () => {
      serve([endpoint('orders-api'), endpoint('orders-web')]);
      const writer = fakeWriter();
      writer.deleteEndpointReleaseBinding
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new NotFoundError('no binding'));
      const { service } = createService(writer);

      const result = await service.remove(
        { ...component, environment: 'staging' },
        'token',
      );

      expect(writer.deleteEndpointReleaseBinding).toHaveBeenCalledWith(
        {
          endpointName: 'orders-api',
          projectName: 'shop',
          namespaceName: 'acme',
          environment: 'staging',
        },
        'token',
      );
      expect(result).toEqual({
        bound: [],
        removed: ['orders-api'],
        skipped: [],
        failed: [],
      });
    });

    it('reports an Endpoint whose binding could not be deleted', async () => {
      serve([endpoint('orders-api')]);
      const writer = fakeWriter();
      writer.deleteEndpointReleaseBinding.mockRejectedValue(new Error('boom'));
      const { service } = createService(writer);

      const result = await service.remove(
        { ...component, environment: 'staging' },
        'token',
      );

      expect(result.failed).toEqual([
        { endpoint: 'orders-api', reason: 'boom' },
      ]);
    });
  });
});
