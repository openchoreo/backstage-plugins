import { render, screen, waitFor } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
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

  it('shows a permission error and offers a retry', async () => {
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
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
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
