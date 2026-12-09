import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  backendMatchProblems,
  type EndpointTrafficBackend,
} from '@openchoreo/backstage-plugin-common';
import { BackendPage, toMatch } from './BackendPage';

const mockClient = {
  fetchEndpointEnvironmentInfo: jest.fn(),
  saveEndpointBackend: jest.fn(),
};
jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: () => mockClient,
}));

const mockEntity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Endpoint',
  metadata: { name: 'trips', namespace: 'acme' },
  spec: {},
};
jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => ({ entity: mockEntity }),
  useAsyncEntity: () => ({ refresh: jest.fn() }),
}));

jest.mock('@openchoreo/backstage-plugin-react', () => ({
  DetailPageLayout: ({ title, actions, children }: any) => (
    <div>
      <h1>{title}</h1>
      {actions}
      {children}
    </div>
  ),
  UnsavedChangesDialog: () => null,
}));

jest.mock(
  '../../../scaffolder/EndpointBackendsField/useProjectWorkloadEndpoints',
  () => ({
    useProjectWorkloadEndpoints: () => ({ options: [], loading: false }),
  }),
);

jest.mock('./RequestFlow', () => ({ RequestFlow: () => null }));

const backend = (
  name: string,
  weight: number,
  extra: Partial<EndpointTrafficBackend> = {},
): EndpointTrafficBackend => ({
  name,
  componentName: name,
  endpoint: 'http',
  weight,
  ...extra,
});

// One object, as the hook's state is, so the page's form isn't reset.
const mockTraffic = {
  info: {
    backends: [
      backend('trips', 100),
      backend('trips-shadow', 0, { mirror: { percent: 20 } }),
    ],
    environments: [],
  },
  loading: false,
  error: null,
};
jest.mock('./useEndpointTraffic', () => ({
  useEndpointTraffic: () => mockTraffic,
}));

describe('toMatch', () => {
  it('drops untouched rows', () => {
    expect(
      toMatch([
        { type: 'header', name: '', compare: 'Exact', value: '' },
        { type: 'path', name: '', compare: 'PathPrefix', value: '' },
      ]),
    ).toEqual({});
  });

  it('keeps a header with a name but no value, so saving says why it can’t', () => {
    const match = toMatch([
      { type: 'header', name: 'x-version', compare: 'Exact', value: 'green' },
      { type: 'header', name: 'x-beta', compare: 'Exact', value: '' },
    ]);
    expect(match.headers).toHaveLength(2);
    expect(backendMatchProblems(match)).toContain('Give a value for x-beta');
  });
});

describe('BackendPage', () => {
  const renderEdit = () =>
    render(
      <MemoryRouter>
        <BackendPage editing="trips-shadow" onBack={jest.fn()} />
      </MemoryRouter>,
    );
  const copyField = () => screen.getByLabelText('Copy');
  const save = () => screen.getByRole('button', { name: 'Save' });

  beforeEach(() => jest.clearAllMocks());

  it('refuses an empty copy, but takes 0', () => {
    renderEdit();
    fireEvent.change(copyField(), { target: { value: '' } });
    expect(
      screen.getByText('Give the copy as a whole percentage from 0 to 100'),
    ).toBeInTheDocument();
    expect(save()).toBeDisabled();

    fireEvent.change(copyField(), { target: { value: '0' } });
    expect(
      screen.queryByText('Give the copy as a whole percentage from 0 to 100'),
    ).toBeNull();
    expect(save()).toBeEnabled();
  });

  it('holds how the backend gets traffic while saving', () => {
    mockClient.fetchEndpointEnvironmentInfo.mockReturnValue(
      new Promise(() => {}),
    );
    renderEdit();
    fireEvent.change(copyField(), { target: { value: '30' } });
    fireEvent.click(save());

    for (const kind of ['By weight', 'By condition', 'Mirror']) {
      expect(screen.getByRole('button', { name: kind })).toBeDisabled();
    }
  });

  it('renders a backend named constructor', () => {
    const before = mockTraffic.info.backends;
    mockTraffic.info.backends = [
      backend('trips', 60),
      backend('constructor', 40),
    ];
    try {
      render(
        <MemoryRouter>
          <BackendPage editing="constructor" onBack={jest.fn()} />
        </MemoryRouter>,
      );
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'Edit constructor',
      );
    } finally {
      mockTraffic.info.backends = before;
    }
  });

  it('hands back the release the save cut', async () => {
    mockClient.fetchEndpointEnvironmentInfo.mockRejectedValue(
      new Error('unavailable'),
    );
    mockClient.saveEndpointBackend.mockResolvedValue({
      backendName: 'trips-shadow',
      latestRelease: 'trips-rel-2',
    });
    const onBack = jest.fn();
    render(
      <MemoryRouter>
        <BackendPage editing="trips-shadow" onBack={onBack} />
      </MemoryRouter>,
    );
    fireEvent.change(copyField(), { target: { value: '30' } });
    fireEvent.click(save());

    await waitFor(() =>
      expect(onBack).toHaveBeenCalledWith(
        { kind: 'add', backendName: 'trips-shadow' },
        null,
        'trips-rel-2',
      ),
    );
  });
});
