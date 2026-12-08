import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { discoveryApiRef } from '@backstage/core-plugin-api';
import {
  openChoreoFetchApiRef,
  ReleaseLineContext,
} from '@openchoreo/backstage-plugin-react';
import { Entity } from '@backstage/catalog-model';
import { ResponseError } from '@backstage/errors';
import { createQueryWrapper } from '@openchoreo/test-utils';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';
import { useReleaseReadiness } from './useReleaseReadiness';

const entity: Entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: {
    name: 'checkout',
    namespace: 'default',
    annotations: {
      'openchoreo.io/project': 'proj-1',
      'openchoreo.io/namespace': 'ns-1',
    },
  },
};

const mockDiscoveryApi = { getBaseUrl: jest.fn() };
const mockFetchApi = { fetch: jest.fn() };
const sourceEntity: Entity = {
  ...entity,
  spec: { workflow: { name: 'build' } },
};

const okResponse = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body } as unknown as Response);

const workloadHttpError = (status: number) =>
  ResponseError.fromResponse(
    new Response(JSON.stringify({ error: { message: 'Workload lookup' } }), {
      status,
    }),
  );

function renderUseReleaseReadiness(
  client: any,
  releaseLine?: string,
  component = entity,
) {
  const QueryWrapper = createQueryWrapper([
    [openChoreoClientApiRef, client],
    [discoveryApiRef, mockDiscoveryApi as any],
    [openChoreoFetchApiRef, mockFetchApi as any],
  ]);
  return renderHook(() => useReleaseReadiness(component), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(
        ReleaseLineContext.Provider,
        { value: { releaseLine } },
        createElement(QueryWrapper, null, children),
      ),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDiscoveryApi.getBaseUrl.mockResolvedValue('http://localhost/openchoreo');
});

describe('useReleaseReadiness', () => {
  it('starts loading with readiness gated off', () => {
    const client = {
      fetchWorkloadInfo: jest.fn().mockReturnValue(new Promise(() => {})),
    };
    const { result } = renderUseReleaseReadiness(client);

    expect(result.current.loading).toBe(true);
    expect(result.current.canCreateRelease).toBe(false);
    expect(result.current.isRefetching).toBe(false);
  });

  it('allows a release once the workload exists (non-source component)', async () => {
    const client = {
      fetchWorkloadInfo: jest.fn().mockResolvedValue({}),
    };
    mockFetchApi.fetch.mockResolvedValue(okResponse([]));
    const { result } = renderUseReleaseReadiness(client);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.isWorkloadMissing).toBe(false);
    expect(result.current.canCreateRelease).toBe(true);
    expect(result.current.alertMessage).toBeNull();
    expect(result.current.isRefetching).toBe(false);
    expect(mockFetchApi.fetch).not.toHaveBeenCalled();
  });

  it('blocks a release and explains why when the workload is missing', async () => {
    const client = {
      fetchWorkloadInfo: jest
        .fn()
        .mockRejectedValue(await workloadHttpError(404)),
    };
    mockFetchApi.fetch.mockResolvedValue(okResponse([]));
    const { result } = renderUseReleaseReadiness(client);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.isWorkloadMissing).toBe(true);
    expect(result.current.canCreateRelease).toBe(false);
    expect(result.current.alertMessage).toBe(
      'Configure your workload to enable deployment.',
    );
    expect(result.current.alertSeverity).toBe('info');
  });

  it('checks the workload and builds of the page release line', async () => {
    const client = {
      fetchWorkloadInfo: jest.fn().mockResolvedValue({}),
    };
    mockFetchApi.fetch.mockResolvedValue(okResponse([]));
    const { result } = renderUseReleaseReadiness(client, 'next', sourceEntity);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(client.fetchWorkloadInfo).toHaveBeenCalledWith(sourceEntity, 'next');
    const url = new URL(mockFetchApi.fetch.mock.calls[0][0]);
    expect(url.pathname).toBe('/openchoreo/builds');
    expect(url.searchParams.get('releaseLine')).toBe('next');
  });

  it('asks for the main line builds outside a release line', async () => {
    const client = {
      fetchWorkloadInfo: jest.fn().mockResolvedValue({}),
    };
    mockFetchApi.fetch.mockResolvedValue(okResponse([]));
    const { result } = renderUseReleaseReadiness(
      client,
      undefined,
      sourceEntity,
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    const url = new URL(mockFetchApi.fetch.mock.calls[0][0]);
    expect(url.searchParams.has('releaseLine')).toBe(false);
  });

  it.each([
    [
      [],
      true,
      true,
      'Run a build to create the workload for this component.',
      'warning',
    ],
    [
      [{ status: 'Pending' }],
      false,
      true,
      'A build is queued or running.',
      'info',
    ],
    [
      [{ status: 'Running' }, { status: 'Failed' }],
      false,
      true,
      'A build is queued or running.',
      'info',
    ],
    [
      [{ status: 'Failed' }],
      false,
      true,
      'Check the build status or retry a failed run.',
      'warning',
    ],
    [
      [{ status: 'Succeeded' }],
      false,
      false,
      'Workload configuration was not created automatically.',
      'error',
    ],
    [
      [{ image: 'example/image:tag' }],
      false,
      false,
      'Workload configuration was not created automatically.',
      'error',
    ],
  ])(
    'distinguishes missing-workload states for build history %j',
    async (builds, needsFirstBuild, showBuildLink, message, severity) => {
      const client = {
        fetchWorkloadInfo: jest
          .fn()
          .mockRejectedValue(await workloadHttpError(404)),
      };
      mockFetchApi.fetch.mockResolvedValue(okResponse(builds));
      const { result } = renderUseReleaseReadiness(
        client,
        undefined,
        sourceEntity,
      );

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.needsFirstBuild).toBe(needsFirstBuild);
      expect(result.current.showBuildLink).toBe(showBuildLink);
      expect(result.current.canCreateRelease).toBe(false);
      expect(result.current.alertMessage).toContain(message);
      expect(result.current.alertSeverity).toBe(severity);
    },
  );

  it.each([{ image: 'example/image:tag' }, { status: 'Succeeded' }])(
    'allows a source release with a workload and build %j',
    async build => {
      const client = {
        fetchWorkloadInfo: jest.fn().mockResolvedValue({}),
      };
      mockFetchApi.fetch.mockResolvedValue(okResponse([build]));
      const { result } = renderUseReleaseReadiness(
        client,
        undefined,
        sourceEntity,
      );

      await waitFor(() => expect(result.current.canCreateRelease).toBe(true));
      expect(result.current.needsFirstBuild).toBe(false);
      expect(result.current.showBuildLink).toBe(false);
      expect(result.current.alertMessage).toBeNull();
    },
  );

  it.each([403, 500])(
    'does not treat workload HTTP %s as a missing workload',
    async status => {
      const client = {
        fetchWorkloadInfo: jest
          .fn()
          .mockRejectedValue(await workloadHttpError(status)),
      };
      mockFetchApi.fetch.mockResolvedValue(okResponse([]));
      const { result } = renderUseReleaseReadiness(
        client,
        undefined,
        sourceEntity,
      );

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.isWorkloadMissing).toBe(false);
      expect(result.current.needsFirstBuild).toBe(false);
      expect(result.current.canCreateRelease).toBe(false);
      expect(result.current.alertMessage).toContain(
        'Unable to check the workload',
      );
      expect(result.current.alertSeverity).toBe('error');
    },
  );

  it('does not turn a failed build-history request into a first-build prompt', async () => {
    const client = {
      fetchWorkloadInfo: jest
        .fn()
        .mockRejectedValue(await workloadHttpError(404)),
    };
    mockFetchApi.fetch.mockResolvedValue({ ok: false, status: 503 });
    const { result } = renderUseReleaseReadiness(
      client,
      undefined,
      sourceEntity,
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.needsFirstBuild).toBe(false);
    expect(result.current.canCreateRelease).toBe(false);
    expect(result.current.alertMessage).toContain(
      'Unable to load build history',
    );
    expect(result.current.alertSeverity).toBe('error');
  });

  it('keeps first-build guidance during a refresh and clears it if build history fails to reload', async () => {
    let finishRefresh!: (response: Response) => void;
    const pendingRefresh = new Promise<Response>(resolve => {
      finishRefresh = resolve;
    });
    const client = {
      fetchWorkloadInfo: jest
        .fn()
        .mockRejectedValue(await workloadHttpError(404)),
    };
    mockFetchApi.fetch
      .mockResolvedValueOnce(okResponse([]))
      .mockReturnValueOnce(pendingRefresh);
    const { result } = renderUseReleaseReadiness(
      client,
      undefined,
      sourceEntity,
    );

    await waitFor(() => expect(result.current.needsFirstBuild).toBe(true));

    act(() => result.current.refetch());
    await waitFor(() => expect(mockFetchApi.fetch).toHaveBeenCalledTimes(2));

    expect(result.current.isRefetching).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.needsFirstBuild).toBe(true);
    expect(result.current.showBuildLink).toBe(true);

    await act(async () => {
      finishRefresh(new Response(null, { status: 503 }));
    });

    await waitFor(() => expect(result.current.alertSeverity).toBe('error'));
    expect(result.current.isRefetching).toBe(false);
    expect(result.current.isWorkloadMissing).toBe(true);
    expect(result.current.needsFirstBuild).toBe(false);
    expect(result.current.showBuildLink).toBe(false);
    expect(result.current.canCreateRelease).toBe(false);
    expect(result.current.alertMessage).toContain(
      'Unable to load build history',
    );
  });
});
