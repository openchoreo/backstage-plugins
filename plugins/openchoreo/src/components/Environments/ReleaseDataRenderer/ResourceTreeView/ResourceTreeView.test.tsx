// Polyfill structuredClone for jsdom (used by dagre internally)
if (typeof globalThis.structuredClone === 'undefined') {
  globalThis.structuredClone = <T,>(val: T): T =>
    JSON.parse(JSON.stringify(val));
}

import { render, screen } from '@testing-library/react';
import { ResourceTreeView } from './ResourceTreeView';

// The drawer has its own tests; this checks what the tree hands it.
const mockPanel = jest.fn();
jest.mock('./ResourceDetailPanel', () => ({
  ResourceDetailPanel: (props: any) => {
    mockPanel(props);
    return null;
  },
}));
jest.mock('./ReleaseStatusBar', () => ({
  ReleaseStatusBar: () => null,
}));

const tree = {
  renderedReleases: [
    {
      name: 'orders-api-development',
      targetPlane: 'dataplane',
      nodes: [
        {
          uid: 'route-uid',
          group: 'gateway.networking.k8s.io',
          version: 'v1',
          kind: 'HTTPRoute',
          name: 'orders-route',
        },
      ],
    },
  ],
} as any;

describe('ResourceTreeView', () => {
  beforeEach(() => mockPanel.mockClear());

  it('roots the tree at a ReleaseBinding by default', () => {
    render(
      <ResourceTreeView
        resourceTreeData={tree}
        releaseBindingData={{ name: 'greeter-development', status: 'Ready' }}
        namespaceName="ns"
        releaseBindingName="greeter-development"
      />,
    );

    expect(screen.getByText('ReleaseBinding')).toBeInTheDocument();
    expect(mockPanel).toHaveBeenLastCalledWith(
      expect.objectContaining({ bindingKind: 'ReleaseBinding' }),
    );
  });

  it("roots an endpoint's tree at its EndpointReleaseBinding", () => {
    render(
      <ResourceTreeView
        resourceTreeData={tree}
        releaseBindingData={{ name: 'orders-api-development', status: 'Ready' }}
        namespaceName="ns"
        releaseBindingName="orders-api-development"
        bindingKind="EndpointReleaseBinding"
      />,
    );

    expect(screen.getByText('EndpointReleaseBinding')).toBeInTheDocument();
    expect(screen.getByText('HTTPRoute')).toBeInTheDocument();
    expect(mockPanel).toHaveBeenLastCalledWith(
      expect.objectContaining({ bindingKind: 'EndpointReleaseBinding' }),
    );
  });
});
