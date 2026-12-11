import { render, screen } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import {
  createMockOpenChoreoClient,
  type MockOpenChoreoClient,
} from '@openchoreo/test-utils';
import { openChoreoClientApiRef } from '../../../../api/OpenChoreoClientApi';
import { ResourceEventsTable } from './ResourceEventsTable';
import type { LayoutNode, TreeBindingKind } from './treeTypes';

const routeNode = {
  id: 'uid-1',
  kind: 'HTTPRoute',
  group: 'gateway.networking.k8s.io',
  version: 'v1',
  name: 'orders-route',
  parentIds: [],
  x: 0,
  y: 0,
  width: 100,
  height: 40,
} as LayoutNode;

const events = {
  events: [
    {
      type: 'Normal',
      reason: 'Accepted',
      message: 'route accepted',
      lastTimestamp: '2026-01-01T00:00:00Z',
    },
  ],
};

const renderTable = (
  mockClient: MockOpenChoreoClient,
  bindingKind?: TreeBindingKind,
) =>
  render(
    <TestApiProvider apis={[[openChoreoClientApiRef, mockClient]]}>
      <ResourceEventsTable
        node={routeNode}
        namespaceName="ns-1"
        releaseBindingName="binding-1"
        bindingKind={bindingKind}
      />
    </TestApiProvider>,
  );

const expectedParams = {
  group: 'gateway.networking.k8s.io',
  version: 'v1',
  kind: 'HTTPRoute',
  name: 'orders-route',
};

describe('ResourceEventsTable', () => {
  it("reads a release binding's events by default", async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchResourceEvents.mockResolvedValue(events);

    renderTable(mockClient);

    expect(await screen.findByText('route accepted')).toBeInTheDocument();
    expect(mockClient.fetchResourceEvents).toHaveBeenCalledWith(
      'ns-1',
      'binding-1',
      expectedParams,
    );
    expect(mockClient.fetchEndpointResourceEvents).not.toHaveBeenCalled();
  });

  it("reads an endpoint release binding's events from its own API", async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointResourceEvents.mockResolvedValue(events);

    renderTable(mockClient, 'EndpointReleaseBinding');

    expect(await screen.findByText('route accepted')).toBeInTheDocument();
    expect(mockClient.fetchEndpointResourceEvents).toHaveBeenCalledWith(
      'ns-1',
      'binding-1',
      expectedParams,
    );
    expect(mockClient.fetchResourceEvents).not.toHaveBeenCalled();
  });
});
