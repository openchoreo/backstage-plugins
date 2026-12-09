import { act, render, screen, waitFor } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import { ResponseError } from '@backstage/errors';
import {
  createMockOpenChoreoClient,
  type MockOpenChoreoClient,
} from '@openchoreo/test-utils';
import { openChoreoClientApiRef } from '../../api/OpenChoreoClientApi';
import type { EndpointEnvironment } from '../../api/OpenChoreoClientApi';
import {
  EndpointReleaseDetailsPage,
  endpointBindingData,
} from './EndpointReleaseDetailsPage';

const entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Endpoint',
  metadata: {
    name: 'orders-api',
    annotations: {
      'openchoreo.io/namespace': 'ns-1',
      'openchoreo.io/project': 'proj-1',
      'openchoreo.io/endpoint': 'orders-api',
    },
  },
};
jest.mock('@backstage/plugin-catalog-react', () => ({
  ...jest.requireActual('@backstage/plugin-catalog-react'),
  useEntity: () => ({ entity }),
}));

jest.mock('@openchoreo/backstage-plugin-react', () => ({
  DetailPageLayout: ({ title, subtitle, actions, children }: any) => (
    <div>
      <h1>{title}</h1>
      <h2>{subtitle}</h2>
      {actions}
      {children}
    </div>
  ),
}));

// The tree has its own tests; this checks what the page hands it.
const mockTreeView = jest.fn();
jest.mock('../Environments/ReleaseDataRenderer/ResourceTreeView', () => ({
  ResourceTreeView: (props: any) => {
    mockTreeView(props);
    return <div data-testid="tree-view" />;
  },
}));

const dev: EndpointEnvironment = {
  name: 'Development',
  resourceName: 'development',
  bindingName: 'orders-api-development',
  endpointRelease: 'orders-api-abc',
  status: 'Ready',
};
const prod: EndpointEnvironment = {
  name: 'Production',
  resourceName: 'production',
};
const tree = {
  renderedReleases: [
    { name: 'orders-api-development', targetPlane: 'dataplane', nodes: [] },
  ],
};

const renderPage = (mockClient: MockOpenChoreoClient, envName: string) =>
  render(
    <TestApiProvider apis={[[openChoreoClientApiRef, mockClient]]}>
      <EndpointReleaseDetailsPage envName={envName} onBack={() => {}} />
    </TestApiProvider>,
  );

beforeEach(() => mockTreeView.mockClear());

describe('EndpointReleaseDetailsPage', () => {
  it("shows the tree of the environment's endpoint release binding", async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev, prod]);
    mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

    renderPage(mockClient, 'development');

    expect(await screen.findByTestId('tree-view')).toBeInTheDocument();
    expect(screen.getByText('Development')).toBeInTheDocument();
    expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledWith(
      'ns-1',
      'orders-api-development',
    );
    expect(mockTreeView).toHaveBeenLastCalledWith(
      expect.objectContaining({
        resourceTreeData: tree,
        namespaceName: 'ns-1',
        releaseBindingName: 'orders-api-development',
        bindingKind: 'EndpointReleaseBinding',
        releaseBindingData: endpointBindingData(dev),
      }),
    );
  });

  it("explains an environment the endpoint isn't deployed to", async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev, prod]);

    renderPage(mockClient, 'production');

    expect(
      await screen.findByText(
        "The endpoint isn't deployed to this environment",
      ),
    ).toBeInTheDocument();
    expect(mockClient.fetchEndpointResourceTree).not.toHaveBeenCalled();
  });

  it('reloads the tree on refresh', async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
    mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

    renderPage(mockClient, 'development');
    await screen.findByTestId('tree-view');

    const refreshed = { renderedReleases: [] };
    mockClient.fetchEndpointResourceTree.mockResolvedValue(refreshed);
    await act(async () => {
      mockTreeView.mock.lastCall[0].onRefresh();
    });

    await waitFor(() =>
      expect(mockTreeView).toHaveBeenLastCalledWith(
        expect.objectContaining({
          resourceTreeData: refreshed,
          isRefreshing: false,
        }),
      ),
    );
    expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledTimes(2);
  });

  it('shows an error when a refresh fails', async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
    mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

    renderPage(mockClient, 'development');
    await screen.findByTestId('tree-view');

    mockClient.fetchEndpointResourceTree.mockRejectedValue(
      new Error('gateway unavailable'),
    );
    await act(async () => {
      mockTreeView.mock.lastCall[0].onRefresh();
    });

    expect(
      await screen.findByText('Error Loading Kubernetes Artifacts'),
    ).toBeInTheDocument();
    expect(screen.getByText('gateway unavailable')).toBeInTheDocument();
  });

  it('polls the tree while the endpoint is deployed', async () => {
    jest.useFakeTimers();
    try {
      const mockClient = createMockOpenChoreoClient();
      mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
      mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

      renderPage(mockClient, 'development');
      await screen.findByTestId('tree-view');
      expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledTimes(1);

      // A failed poll keeps the last tree instead of showing an error.
      mockClient.fetchEndpointResourceTree.mockRejectedValueOnce(
        new Error('blip'),
      );
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });

      expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('tree-view')).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the tree and polling when a poll briefly loses the binding', async () => {
    jest.useFakeTimers();
    try {
      const mockClient = createMockOpenChoreoClient();
      mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
      mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

      renderPage(mockClient, 'development');
      await screen.findByTestId('tree-view');

      // The backend reads a failed binding list as no bindings.
      mockClient.fetchEndpointEnvironmentInfo.mockResolvedValueOnce([
        { ...dev, bindingName: undefined, endpointRelease: undefined },
      ]);
      const polled = { renderedReleases: [] };
      mockClient.fetchEndpointResourceTree.mockResolvedValueOnce(polled);
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });

      expect(mockClient.fetchEndpointResourceTree).toHaveBeenLastCalledWith(
        'ns-1',
        'orders-api-development',
      );
      expect(mockTreeView).toHaveBeenLastCalledWith(
        expect.objectContaining({
          resourceTreeData: polled,
          releaseBindingName: 'orders-api-development',
        }),
      );

      // Polling carries on.
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(mockClient.fetchEndpointEnvironmentInfo).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows the endpoint as undeployed when a poll finds its binding gone', async () => {
    jest.useFakeTimers();
    try {
      const mockClient = createMockOpenChoreoClient();
      mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
      mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

      renderPage(mockClient, 'development');
      await screen.findByTestId('tree-view');

      mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([
        { ...dev, bindingName: undefined, endpointRelease: undefined },
      ]);
      mockClient.fetchEndpointResourceTree.mockRejectedValue(
        await ResponseError.fromResponse(
          new Response('not found', { status: 404 }),
        ),
      );
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });

      expect(
        screen.getByText("The endpoint isn't deployed to this environment"),
      ).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the tree when a refresh briefly loses the binding', async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
    mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

    renderPage(mockClient, 'development');
    await screen.findByTestId('tree-view');

    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValueOnce([
      { ...dev, bindingName: undefined, endpointRelease: undefined },
    ]);
    await act(async () => {
      mockTreeView.mock.lastCall[0].onRefresh();
    });

    await waitFor(() =>
      expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledTimes(2),
    );
    expect(screen.getByTestId('tree-view')).toBeInTheDocument();
    expect(
      screen.queryByText("The endpoint isn't deployed to this environment"),
    ).not.toBeInTheDocument();
    expect(mockTreeView).toHaveBeenLastCalledWith(
      expect.objectContaining({
        resourceTreeData: tree,
        releaseBindingName: 'orders-api-development',
        isRefreshing: false,
      }),
    );
  });

  it('skips polls while a slow refresh is pending, then shows its tree', async () => {
    jest.useFakeTimers();
    try {
      const mockClient = createMockOpenChoreoClient();
      mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
      mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

      renderPage(mockClient, 'development');
      await screen.findByTestId('tree-view');

      let resolveRefresh: (value: unknown) => void = () => {};
      mockClient.fetchEndpointResourceTree.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveRefresh = resolve;
          }),
      );
      await act(async () => {
        mockTreeView.mock.lastCall[0].onRefresh();
      });
      await act(async () => {
        jest.advanceTimersByTime(30_000);
      });

      // Three poll ticks passed; none started a load over the refresh.
      expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledTimes(2);

      const refreshed = { renderedReleases: [] };
      await act(async () => {
        resolveRefresh(refreshed);
      });
      expect(mockTreeView).toHaveBeenLastCalledWith(
        expect.objectContaining({
          resourceTreeData: refreshed,
          isRefreshing: false,
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("skips polls while a new environment's load is pending", async () => {
    jest.useFakeTimers();
    try {
      const staging: EndpointEnvironment = {
        name: 'Staging',
        resourceName: 'staging',
        bindingName: 'orders-api-staging',
        status: 'Ready',
      };
      const stagingTree = {
        renderedReleases: [
          { name: 'orders-api-staging', targetPlane: 'dataplane', nodes: [] },
        ],
      };
      let resolveStaging: (value: unknown) => void = () => {};
      const mockClient = createMockOpenChoreoClient();
      mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev, staging]);
      mockClient.fetchEndpointResourceTree.mockImplementation(
        (_ns: string, binding: string) =>
          binding === 'orders-api-staging'
            ? new Promise(resolve => {
                resolveStaging = resolve;
              })
            : Promise.resolve(tree),
      );

      const { rerender } = renderPage(mockClient, 'development');
      await screen.findByTestId('tree-view');
      await act(async () => {
        rerender(
          <TestApiProvider apis={[[openChoreoClientApiRef, mockClient]]}>
            <EndpointReleaseDetailsPage envName="staging" onBack={() => {}} />
          </TestApiProvider>,
        );
      });
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });

      // The poll skipped, so the page still waits for staging instead of
      // showing development's tree.
      expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledTimes(2);
      expect(
        screen.getByText('Loading Kubernetes artifacts...'),
      ).toBeInTheDocument();

      await act(async () => {
        resolveStaging(stagingTree);
      });
      expect(mockTreeView).toHaveBeenLastCalledWith(
        expect.objectContaining({
          resourceTreeData: stagingTree,
          releaseBindingName: 'orders-api-staging',
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps the new environment's tree when the old one's load finishes last", async () => {
    const staging: EndpointEnvironment = {
      name: 'Staging',
      resourceName: 'staging',
      bindingName: 'orders-api-staging',
      endpointRelease: 'orders-api-abc',
      status: 'Ready',
    };
    const stagingTree = {
      renderedReleases: [
        { name: 'orders-api-staging', targetPlane: 'dataplane', nodes: [] },
      ],
    };
    let resolveDevTree: (value: unknown) => void = () => {};
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev, staging]);
    mockClient.fetchEndpointResourceTree.mockImplementation(
      (_ns: string, binding: string) =>
        binding === 'orders-api-development'
          ? new Promise(resolve => {
              resolveDevTree = resolve;
            })
          : Promise.resolve(stagingTree),
    );

    const { rerender } = renderPage(mockClient, 'development');
    await waitFor(() =>
      expect(mockClient.fetchEndpointResourceTree).toHaveBeenCalledTimes(1),
    );
    rerender(
      <TestApiProvider apis={[[openChoreoClientApiRef, mockClient]]}>
        <EndpointReleaseDetailsPage envName="staging" onBack={() => {}} />
      </TestApiProvider>,
    );
    await screen.findByTestId('tree-view');

    await act(async () => {
      resolveDevTree(tree);
    });

    expect(screen.getByText('Staging')).toBeInTheDocument();
    expect(mockTreeView).toHaveBeenLastCalledWith(
      expect.objectContaining({
        resourceTreeData: stagingTree,
        releaseBindingName: 'orders-api-staging',
      }),
    );
  });

  it('keeps the latest refresh when an earlier one finishes last', async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
    mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);

    renderPage(mockClient, 'development');
    await screen.findByTestId('tree-view');

    let resolveFirst: (value: unknown) => void = () => {};
    const stale = { renderedReleases: [] };
    const latest = {
      renderedReleases: [
        { name: 'orders-api-latest', targetPlane: 'dataplane', nodes: [] },
      ],
    };
    mockClient.fetchEndpointResourceTree
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(latest);

    await act(async () => {
      mockTreeView.mock.lastCall[0].onRefresh();
    });
    await act(async () => {
      mockTreeView.mock.lastCall[0].onRefresh();
    });
    await waitFor(() =>
      expect(mockTreeView).toHaveBeenLastCalledWith(
        expect.objectContaining({
          resourceTreeData: latest,
          isRefreshing: false,
        }),
      ),
    );

    await act(async () => {
      resolveFirst(stale);
    });

    expect(mockTreeView).toHaveBeenLastCalledWith(
      expect.objectContaining({
        resourceTreeData: latest,
        isRefreshing: false,
      }),
    );
  });

  it('shows a permission error, and loads again on retry', async () => {
    const mockClient = createMockOpenChoreoClient();
    mockClient.fetchEndpointEnvironmentInfo.mockResolvedValue([dev]);
    mockClient.fetchEndpointResourceTree.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { status: 403 }),
    );

    renderPage(mockClient, 'development');

    await waitFor(() =>
      expect(
        screen.getByText('Error Loading Kubernetes Artifacts'),
      ).toBeInTheDocument(),
    );
    mockClient.fetchEndpointResourceTree.mockResolvedValue(tree);
    await act(async () => {
      screen.getByRole('button', { name: 'Retry' }).click();
    });

    expect(await screen.findByTestId('tree-view')).toBeInTheDocument();
  });
});

describe('endpointBindingData', () => {
  it("gives the tree the binding's name, environment, release and status", () => {
    expect(
      endpointBindingData({
        ...dev,
        status: 'NotReady',
        statusReason: 'ResourcesProgressing',
      }),
    ).toEqual({
      name: 'orders-api-development',
      environment: 'development',
      releaseName: 'orders-api-abc',
      status: 'NotReady',
      statusReason: 'ResourcesProgressing',
      statusMessage: undefined,
    });
  });
});
