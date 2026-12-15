import { act, renderHook, waitFor } from '@testing-library/react';
import type { Entity } from '@backstage/catalog-model';
import {
  endpointTypeKey,
  type ComponentEndpointSummary,
} from '@openchoreo/backstage-plugin-common';
import { useComponentEndpoints } from './useComponentEndpoints';

const client = {
  fetchComponentEndpoints: jest.fn(),
  fetchReleaseLineEndpointDrafts: jest.fn(),
  createComponentEndpoint: jest.fn(),
  updateComponentEndpoint: jest.fn(),
  deleteComponentEndpoint: jest.fn(),
  retireComponentEndpoint: jest.fn(),
};

jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: () => client,
}));

const entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: { name: 'orders' },
} as Entity;

const unmanagedHttp = { kind: 'ClusterEndpointType', name: 'unmanaged-http' };

function summary(
  name: string,
  workloadEndpoint: string,
): ComponentEndpointSummary {
  return {
    name,
    releaseLine: 'next',
    workloadEndpoint,
    typeKind: 'ClusterEndpointType',
    typeName: 'unmanaged-http',
    visibility: ['external'],
    parameters: {},
    autoDeploy: true,
  };
}

describe('useComponentEndpoints on a release line', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    client.fetchComponentEndpoints.mockResolvedValue({
      endpoints: [
        summary('orders-next-api', 'api'),
        summary('orders-next-old', 'old'),
      ],
      allowedEndpoints: [
        { protocols: ['HTTP'], ref: unmanagedHttp, default: true },
      ],
    });
    client.updateComponentEndpoint.mockImplementation(
      async (_e: Entity, name: string, update: { visibility: string[] }) => ({
        ...summary(name, 'api'),
        visibility: update.visibility,
      }),
    );
    client.deleteComponentEndpoint.mockResolvedValue(undefined);
    client.retireComponentEndpoint.mockResolvedValue(undefined);
    client.createComponentEndpoint.mockResolvedValue({
      name: 'orders-next-admin',
    });
  });

  it("loads and saves only the line's Endpoints", async () => {
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(client.fetchComponentEndpoints).toHaveBeenCalledWith(entity, 'next');

    act(() => {
      result.current.prepare({
        api: { protocol: 'HTTP', visibility: ['external'] },
        old: { protocol: 'HTTP', visibility: ['external'] },
      });
    });
    // The api endpoint moves to internal, old is gone, and admin is new.
    const endpoints = {
      api: { protocol: 'HTTP', visibility: ['internal'] },
      admin: { protocol: 'HTTP', visibility: ['external'] },
    };
    act(() => {
      result.current.setChoice('admin', {
        type: endpointTypeKey(unmanagedHttp),
      });
    });
    let applied: Awaited<ReturnType<typeof result.current.apply>> | undefined;
    await act(async () => {
      applied = await result.current.apply(endpoints, true, 'development');
    });
    // The deploy view waits for the new releases of these two.
    expect(applied?.changedEndpoints).toEqual([
      'orders-next-api',
      'orders-next-admin',
    ]);

    // old's Endpoint is deleted with its workload endpoint: unbound in
    // development, where the release without it goes now, and left to leave
    // later environments as that release is promoted.
    expect(client.deleteComponentEndpoint).not.toHaveBeenCalled();
    expect(client.retireComponentEndpoint).toHaveBeenCalledWith(
      entity,
      'orders-next-old',
      'development',
      'next',
    );
    expect(client.updateComponentEndpoint).toHaveBeenCalledWith(
      entity,
      'orders-next-api',
      expect.objectContaining({ visibility: ['internal'] }),
      'next',
    );
    expect(client.createComponentEndpoint).toHaveBeenCalledWith(
      entity,
      expect.objectContaining({ workloadEndpoint: 'admin' }),
      'next',
    );
    expect(result.current.originals.map(o => [o.name, o.releaseLine])).toEqual([
      ['orders-next-api', 'next'],
      ['orders-next-admin', 'next'],
    ]);
  });

  it("warns, without failing the save, when a removed Endpoint's cleanup fails", async () => {
    client.retireComponentEndpoint.mockResolvedValue({
      bound: [],
      removed: [],
      skipped: [],
      failed: [{ endpoint: 'orders-next-old', reason: 'binding is locked' }],
    });
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.prepare({
        api: { protocol: 'HTTP', visibility: ['external'] },
        old: { protocol: 'HTTP', visibility: ['external'] },
      });
    });

    let warnings: string[] = [];
    await act(async () => {
      ({ warnings } = await result.current.apply(
        { api: { protocol: 'HTTP', visibility: ['external'] } },
        true,
        'development',
      ));
    });

    expect(warnings).toEqual([
      expect.stringContaining(
        'Endpoint orders-next-old was removed, but cleaning it up failed: binding is locked.',
      ),
    ]);
    // It's gone from the page all the same: it's marked deleted.
    expect(result.current.originals.map(o => o.name)).toEqual([
      'orders-next-api',
    ]);
  });

  it('returns no warnings when every removed Endpoint is cleaned up', async () => {
    client.retireComponentEndpoint.mockResolvedValue({
      bound: [],
      removed: ['orders-next-old'],
      skipped: [],
      failed: [],
    });
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.prepare({
        api: { protocol: 'HTTP', visibility: ['external'] },
        old: { protocol: 'HTTP', visibility: ['external'] },
      });
    });

    let warnings: string[] | undefined;
    await act(async () => {
      ({ warnings } = await result.current.apply(
        { api: { protocol: 'HTTP', visibility: ['external'] } },
        true,
        'development',
      ));
    });

    expect(warnings).toEqual([]);
  });

  it('leaves the first environment bound when the component deploys by hand', async () => {
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.prepare({
        api: { protocol: 'HTTP', visibility: ['external'] },
        old: { protocol: 'HTTP', visibility: ['external'] },
      });
    });
    await act(() =>
      result.current.apply(
        { api: { protocol: 'HTTP', visibility: ['external'] } },
        false,
        'development',
      ),
    );
    // Deploying the release without old unbinds it (the deploy follow step).
    expect(client.retireComponentEndpoint).toHaveBeenCalledWith(
      entity,
      'orders-next-old',
      undefined,
      'next',
    );
  });

  it('creates a new Endpoint for a workload endpoint added again, unrelated to the deleted one', async () => {
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.prepare({
        api: { protocol: 'HTTP', visibility: ['external'] },
        old: { protocol: 'HTTP', visibility: ['external'] },
      });
    });
    // old is deleted, then a new row by the same name is added before saving
    // again: the second save creates a new Endpoint for it.
    await act(() =>
      result.current.apply(
        { api: { protocol: 'HTTP', visibility: ['external'] } },
        true,
        'development',
      ),
    );
    act(() => {
      result.current.setChoice('old', { type: endpointTypeKey(unmanagedHttp) });
    });
    await act(() =>
      result.current.apply(
        {
          api: { protocol: 'HTTP', visibility: ['external'] },
          old: { protocol: 'HTTP', visibility: ['project'] },
        },
        true,
        'development',
      ),
    );
    expect(client.retireComponentEndpoint).toHaveBeenCalledTimes(1);
    expect(client.createComponentEndpoint).toHaveBeenCalledWith(
      entity,
      expect.objectContaining({ workloadEndpoint: 'old' }),
      'next',
    );
    expect(client.updateComponentEndpoint).not.toHaveBeenCalled();
  });

  describe('two Endpoints on one workload endpoint', () => {
    beforeEach(() => {
      client.fetchComponentEndpoints.mockResolvedValue({
        endpoints: [
          summary('orders-next-api', 'api'),
          {
            ...summary('orders-next-api-mesh', 'api'),
            visibility: ['project'],
          },
        ],
        allowedEndpoints: [
          { protocols: ['HTTP'], ref: unmanagedHttp, default: true },
        ],
      });
    });

    it("keeps the second one's visibility and parameters apart", async () => {
      const { result } = renderHook(() =>
        useComponentEndpoints(entity, { releaseLine: 'next' }),
      );
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.secondaries).toEqual({
        'orders-next-api-mesh': { visibility: ['project'], parameters: {} },
      });
    });

    it("saves the second one's own visibility", async () => {
      const { result } = renderHook(() =>
        useComponentEndpoints(entity, { releaseLine: 'next' }),
      );
      await waitFor(() => expect(result.current.loading).toBe(false));
      act(() => {
        result.current.prepare({
          api: { protocol: 'HTTP', visibility: ['external'] },
        });
        result.current.setSecondary('orders-next-api-mesh', {
          visibility: ['project', 'namespace'],
          parameters: {},
        });
      });
      await act(() =>
        result.current.apply(
          { api: { protocol: 'HTTP', visibility: ['external'] } },
          true,
          'development',
        ),
      );
      expect(client.updateComponentEndpoint).toHaveBeenCalledTimes(1);
      expect(client.updateComponentEndpoint).toHaveBeenCalledWith(
        entity,
        'orders-next-api-mesh',
        expect.objectContaining({
          visibility: ['project', 'namespace'],
          workloadEndpoint: 'api',
        }),
        'next',
      );
    });
  });

  it('retires both Endpoints when their shared workload endpoint is removed', async () => {
    client.fetchComponentEndpoints.mockResolvedValue({
      endpoints: [
        summary('orders-next-api', 'api'),
        { ...summary('orders-next-api-mesh', 'api'), visibility: ['project'] },
      ],
      allowedEndpoints: [
        { protocols: ['HTTP'], ref: unmanagedHttp, default: true },
      ],
    });
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.prepare({
        api: { protocol: 'HTTP', visibility: ['external'] },
      });
    });
    await act(() => result.current.apply({}, true, 'development'));
    expect(client.deleteComponentEndpoint).not.toHaveBeenCalled();
    expect(
      client.retireComponentEndpoint.mock.calls.map(c => c[1]).sort(),
    ).toEqual(['orders-next-api', 'orders-next-api-mesh']);
  });

  it('keeps a legacy ComponentType in the legacy form, saving no Endpoints', async () => {
    client.fetchComponentEndpoints.mockResolvedValue({
      endpoints: [],
      allowedEndpoints: [],
      legacyEndpoints: true,
    });
    const { result } = renderHook(() => useComponentEndpoints(entity));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.mode).toBe('legacy');

    const endpoints: Record<
      string,
      { protocol: string; visibility: string[] }
    > = { api: { protocol: 'HTTP', visibility: ['external'] } };
    let rows = endpoints;
    act(() => {
      rows = result.current.prepare(endpoints);
    });
    expect(rows).toBe(endpoints);
    await act(() => result.current.apply(rows, true));
    expect(client.createComponentEndpoint).not.toHaveBeenCalled();
    expect(client.updateComponentEndpoint).not.toHaveBeenCalled();
    expect(client.deleteComponentEndpoint).not.toHaveBeenCalled();
  });

  it('shows no form for a ComponentType without the annotation or allowedEndpoints', async () => {
    client.fetchComponentEndpoints.mockResolvedValue({
      endpoints: [],
      allowedEndpoints: [],
      legacyEndpoints: false,
    });
    const { result } = renderHook(() => useComponentEndpoints(entity));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.mode).toBe('none');
  });

  it('records workload endpoints from before Endpoints, which get no card', async () => {
    client.fetchComponentEndpoints.mockResolvedValue({
      endpoints: [summary('orders-api', 'api')],
      allowedEndpoints: [
        { protocols: ['HTTP'], ref: unmanagedHttp, default: true },
      ],
    });
    const { result } = renderHook(() => useComponentEndpoints(entity));
    await waitFor(() => expect(result.current.loading).toBe(false));

    const old = { protocol: 'HTTP', visibility: ['external'] };
    act(() => {
      result.current.prepare({
        api: { protocol: 'HTTP' },
        old,
        internal: { protocol: 'HTTP', visibility: ['project'] },
      });
    });
    expect(result.current.deprecatedRows).toEqual({ old });
  });

  it('opens the Endpoints form for a ComponentType without the annotation', async () => {
    const { result } = renderHook(() => useComponentEndpoints(entity));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.mode).toBe('endpoints');
  });

  it("loads the main line's Endpoints without a release line", async () => {
    const { result } = renderHook(() => useComponentEndpoints(entity));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(client.fetchComponentEndpoints).toHaveBeenCalledWith(
      entity,
      undefined,
    );
  });
});

describe('useComponentEndpoints on a release line without Endpoints', () => {
  const draft = {
    name: 'orders-next-api',
    componentName: 'orders',
    projectName: 'store',
    releaseLine: 'next',
    workloadEndpoint: 'api',
    typeKind: 'ClusterEndpointType' as const,
    typeName: 'unmanaged-http',
    visibility: ['external'],
    parameters: { pathPrefix: '/orders' },
    autoDeploy: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    client.fetchComponentEndpoints.mockResolvedValue({
      endpoints: [],
      allowedEndpoints: [
        { protocols: ['HTTP'], ref: unmanagedHttp, default: true },
      ],
    });
    client.fetchReleaseLineEndpointDrafts.mockResolvedValue([draft]);
    client.createComponentEndpoint.mockResolvedValue({
      name: 'orders-next-api',
    });
  });

  it("prefills the line's rows from the main line and creates them on save", async () => {
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(client.fetchReleaseLineEndpointDrafts).toHaveBeenCalledWith(
      entity,
      'next',
    );
    expect(result.current.draftedFromMain).toBe(1);
    expect(result.current.choices.api).toEqual({
      type: endpointTypeKey(unmanagedHttp),
      parameters: { pathPrefix: '/orders' },
    });

    let rows: Record<string, { protocol: string; visibility?: string[] }> = {};
    act(() => {
      rows = result.current.prepare({ api: { protocol: 'HTTP' } });
    });
    expect(rows.api.visibility).toEqual(['external']);
    expect(result.current.mode).toBe('endpoints');

    await act(() => result.current.apply(rows, true));
    expect(client.createComponentEndpoint).toHaveBeenCalledWith(
      entity,
      expect.objectContaining({
        workloadEndpoint: 'api',
        typeName: 'unmanaged-http',
        visibility: ['external'],
        parameters: { pathPrefix: '/orders' },
      }),
      'next',
    );
    expect(result.current.draftedFromMain).toBe(0);
  });

  it('drafts nothing for the main line', async () => {
    const { result } = renderHook(() => useComponentEndpoints(entity));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(client.fetchReleaseLineEndpointDrafts).not.toHaveBeenCalled();
    expect(result.current.draftedFromMain).toBe(0);
  });

  it('drafts nothing for a line that has Endpoints already', async () => {
    client.fetchComponentEndpoints.mockResolvedValue({
      endpoints: [summary('orders-next-api', 'api')],
      allowedEndpoints: [],
    });
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(client.fetchReleaseLineEndpointDrafts).not.toHaveBeenCalled();
  });

  it('opens without drafts when they cannot be fetched', async () => {
    client.fetchReleaseLineEndpointDrafts.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() =>
      useComponentEndpoints(entity, { releaseLine: 'next' }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.loadError).toBeNull();
    expect(result.current.draftedFromMain).toBe(0);
  });
});
