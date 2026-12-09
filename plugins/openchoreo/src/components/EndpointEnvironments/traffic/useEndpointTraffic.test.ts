import { act, renderHook, waitFor } from '@testing-library/react';
import type { Entity } from '@backstage/catalog-model';
import { useEndpointTraffic } from './useEndpointTraffic';

const mockClient = { fetchEndpointTraffic: jest.fn() };
jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: () => mockClient,
}));

const endpoint = (name: string): Entity => ({
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Endpoint',
  metadata: { name, namespace: 'acme' },
  spec: {},
});

const trafficOf = (name: string) => ({
  backends: [{ name, componentName: name, endpoint: 'http', weight: 100 }],
  environments: [],
});

describe('useEndpointTraffic', () => {
  beforeEach(() => jest.clearAllMocks());

  it('ignores a read for an Endpoint shown before', async () => {
    mockClient.fetchEndpointTraffic.mockImplementation(async (e: Entity) =>
      trafficOf(e.metadata.name),
    );
    const { result, rerender } = renderHook(
      ({ entity }) => useEndpointTraffic(entity),
      { initialProps: { entity: endpoint('orders') } },
    );
    await waitFor(() =>
      expect(result.current.info?.backends[0].name).toBe('orders'),
    );
    const ordersRefetch = result.current.refetch;

    rerender({ entity: endpoint('payments') });
    await waitFor(() =>
      expect(result.current.info?.backends[0].name).toBe('payments'),
    );
    mockClient.fetchEndpointTraffic.mockClear();

    await act(() => ordersRefetch());
    expect(mockClient.fetchEndpointTraffic).not.toHaveBeenCalled();
    expect(result.current.info?.backends[0].name).toBe('payments');
    expect(result.current.loading).toBe(false);
  });

  it('shows a retry as loading until it answers', async () => {
    mockClient.fetchEndpointTraffic.mockRejectedValueOnce(
      new Error('unavailable'),
    );
    const orders = endpoint('orders');
    const { result } = renderHook(() => useEndpointTraffic(orders));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.loading).toBe(false);

    let answer: (info: unknown) => void = () => {};
    mockClient.fetchEndpointTraffic.mockReturnValueOnce(
      new Promise(resolve => {
        answer = resolve;
      }),
    );
    let retry: Promise<void> = Promise.resolve();
    act(() => {
      retry = result.current.refetch();
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      answer(trafficOf('orders'));
      await retry;
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('never shows an Endpoint shown before while the new one fails to load', async () => {
    mockClient.fetchEndpointTraffic.mockImplementationOnce(async (e: Entity) =>
      trafficOf(e.metadata.name),
    );
    const { result, rerender } = renderHook(
      ({ entity }) => useEndpointTraffic(entity),
      { initialProps: { entity: endpoint('orders') } },
    );
    await waitFor(() =>
      expect(result.current.info?.backends[0].name).toBe('orders'),
    );

    mockClient.fetchEndpointTraffic.mockRejectedValueOnce(
      new Error('unavailable'),
    );
    rerender({ entity: endpoint('payments') });
    expect(result.current.info).toBeNull();
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.info).toBeNull();
  });
});
