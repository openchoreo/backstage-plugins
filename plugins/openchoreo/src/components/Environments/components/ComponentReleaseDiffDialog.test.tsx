import { act, render, screen } from '@testing-library/react';
import { ComponentReleaseDiffDialog } from './ComponentReleaseDiffDialog';

const fetchComponentRelease = jest.fn();
const fetchEndpointRelease = jest.fn();

jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: () => ({ fetchComponentRelease, fetchEndpointRelease }),
}));
jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => ({ entity: { metadata: { name: 'tp-grpc' } } }),
}));
jest.mock('@openchoreo/backstage-plugin-react', () => ({
  YamlDiffViewer: ({
    originalLabel,
    modifiedLabel,
    modified,
  }: {
    originalLabel: string;
    modifiedLabel: string;
    modified: string;
  }) => (
    <div data-testid="yaml-diff">
      {originalLabel} | {modifiedLabel} | {modified}
    </div>
  ),
}));
jest.mock('@openchoreo/backstage-design-system', () => ({
  YamlViewer: ({ value }: { value: string }) => (
    <pre data-testid="yaml-view">{value}</pre>
  ),
}));

const endpointRelease = (visibility: string[], template: unknown) => ({
  success: true,
  data: {
    spec: {
      endpointType: {
        kind: 'ClusterEndpointType',
        name: 'grpc',
        spec: template,
      },
      visibility,
    },
  },
});

describe('ComponentReleaseDiffDialog', () => {
  beforeEach(() => {
    fetchComponentRelease.mockReset();
    fetchEndpointRelease.mockReset();
  });

  it("says there are no component changes and diffs a changed Endpoint's own fields", async () => {
    fetchEndpointRelease.mockImplementation((_e, name: string) =>
      Promise.resolve(
        name === 'g1'
          ? endpointRelease(['project', 'external'], { v: 1 })
          : endpointRelease(['project', 'namespace', 'external'], { v: 1 }),
      ),
    );
    render(
      <ComponentReleaseDiffDialog
        open
        onClose={() => {}}
        environmentName="Staging"
        releaseName="tp-grpc-1"
        upstreamEnvName="Development"
        upstreamReleaseName="tp-grpc-1"
        endpointDiffs={[
          { name: 'tp-grpc-grpc', fromRelease: 'g1', toRelease: 'g2' },
        ]}
      />,
    );

    expect(
      screen.getByText(
        'No component changes: both environments run tp-grpc-1.',
      ),
    ).toBeInTheDocument();
    expect(fetchComponentRelease).not.toHaveBeenCalled();
    expect(screen.getByText('Endpoint tp-grpc-grpc')).toBeInTheDocument();
    const diff = await screen.findByTestId('yaml-diff');
    expect(diff).toHaveTextContent('Staging (g1) | Development (g2)');
    expect(diff).toHaveTextContent('namespace');
    expect(diff).not.toHaveTextContent('v: 1');
  });

  it('notes a template change when the Endpoint fields are the same', async () => {
    fetchEndpointRelease.mockImplementation((_e, name: string) =>
      Promise.resolve(
        endpointRelease(['project', 'external'], { v: name === 'g1' ? 1 : 2 }),
      ),
    );
    render(
      <ComponentReleaseDiffDialog
        open
        onClose={() => {}}
        environmentName="Staging"
        releaseName="tp-grpc-1"
        upstreamEnvName="Development"
        upstreamReleaseName="tp-grpc-1"
        endpointDiffs={[
          { name: 'tp-grpc-grpc', fromRelease: 'g1', toRelease: 'g2' },
        ]}
      />,
    );

    expect(
      await screen.findByText(
        'The ClusterEndpointType grpc template changed between these releases.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The Endpoint's own fields are the same in both releases.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('yaml-diff')).toBeNull();
  });

  it('shows an Endpoint the target has not deployed as new', async () => {
    fetchEndpointRelease.mockResolvedValue(
      endpointRelease(['project'], { v: 1 }),
    );
    render(
      <ComponentReleaseDiffDialog
        open
        onClose={() => {}}
        environmentName="Staging"
        releaseName="tp-grpc-1"
        upstreamEnvName="Development"
        upstreamReleaseName="tp-grpc-1"
        endpointDiffs={[{ name: 'tp-grpc-grpc', toRelease: 'g2' }]}
      />,
    );

    expect(await screen.findByTestId('yaml-view')).toHaveTextContent(
      'endpointType: ClusterEndpointType/grpc',
    );
    expect(screen.getByText(/Not deployed in/)).toBeInTheDocument();
  });

  it('ignores a late response for a release no longer compared', async () => {
    // g1 has template v1; g2 and g3 have v2. g1 answers last.
    let answerG1: (value: unknown) => void = () => {};
    fetchEndpointRelease.mockImplementation((_e, name: string) =>
      name === 'g1'
        ? new Promise(resolve => {
            answerG1 = resolve;
          })
        : Promise.resolve(endpointRelease(['project'], { v: 2 })),
    );
    const dialog = (fromRelease: string) => (
      <ComponentReleaseDiffDialog
        open
        onClose={() => {}}
        environmentName="Staging"
        releaseName="tp-grpc-1"
        upstreamEnvName="Development"
        upstreamReleaseName="tp-grpc-1"
        endpointDiffs={[{ name: 'tp-grpc-grpc', fromRelease, toRelease: 'g3' }]}
      />
    );
    const { rerender } = render(dialog('g1'));
    rerender(dialog('g2'));
    expect(
      await screen.findByText(
        "The Endpoint's own fields are the same in both releases.",
      ),
    ).toBeInTheDocument();

    await act(async () => {
      answerG1(endpointRelease(['project'], { v: 1 }));
    });

    expect(screen.queryByText(/template changed/)).toBeNull();
  });

  it('shows a deleted Endpoint the promotion removes', async () => {
    fetchEndpointRelease.mockResolvedValue(
      endpointRelease(['external'], { v: 1 }),
    );
    render(
      <ComponentReleaseDiffDialog
        open
        onClose={() => {}}
        environmentName="Staging"
        releaseName="tp-grpc-1"
        upstreamEnvName="Development"
        upstreamReleaseName="tp-grpc-1"
        endpointDiffs={[
          { name: 'tp-grpc-admin', fromRelease: 'a1', removed: true },
        ]}
      />,
    );

    expect(await screen.findByTestId('yaml-view')).toHaveTextContent(
      'external',
    );
    expect(
      screen.getByText(/the promotion removes it from there/),
    ).toBeInTheDocument();
    expect(fetchEndpointRelease).toHaveBeenCalledTimes(1);
  });

  it('still diffs two different component releases', async () => {
    fetchComponentRelease.mockImplementation((_e, name: string) =>
      Promise.resolve({ success: true, data: { metadata: { name } } }),
    );
    render(
      <ComponentReleaseDiffDialog
        open
        onClose={() => {}}
        environmentName="Staging"
        releaseName="tp-grpc-1"
        upstreamEnvName="Development"
        upstreamReleaseName="tp-grpc-2"
      />,
    );

    expect(await screen.findByTestId('yaml-diff')).toHaveTextContent(
      'Staging (tp-grpc-1) | Development (tp-grpc-2)',
    );
    expect(screen.queryByText(/No component changes/)).toBeNull();
  });
});
