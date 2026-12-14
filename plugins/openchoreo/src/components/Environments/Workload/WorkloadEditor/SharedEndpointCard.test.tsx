import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentEndpointSummary } from '@openchoreo/backstage-plugin-common';
import { SharedEndpointCard } from './SharedEndpointCard';

jest.mock('./EndpointExposure', () => ({
  endpointTypeLabel: (key: string) => key.split('/')[1],
  EndpointTypeParameters: (props: any) => (
    <button
      type="button"
      onClick={() => props.onChange({ ...props.parameters, path: '/mesh' })}
    >
      set path
    </button>
  ),
}));

jest.mock('./EndpointTypePicker', () => ({
  fallbackTypeDescription: () => 'Routes HTTP traffic.',
}));

const mesh: ComponentEndpointSummary = {
  name: 'orders-api-mesh',
  workloadEndpoint: 'api',
  typeKind: 'ClusterEndpointType',
  typeName: 'http',
  visibility: ['project'],
  parameters: {},
  autoDeploy: true,
  ready: { status: 'True' },
};

function renderCard(
  overrides: Partial<Parameters<typeof SharedEndpointCard>[0]> = {},
) {
  const props = {
    original: mesh,
    workloadEndpoint: 'api',
    row: {
      type: 'HTTP',
      protocol: 'HTTP',
      port: 9090,
      visibility: ['external'],
    },
    edit: { visibility: ['project'], parameters: {} },
    allowedEndpoints: [],
    schemas: {},
    details: {},
    isNameTaken: () => false,
    disabled: false,
    locked: false,
    editing: false,
    onStartEdit: jest.fn(),
    onEndEdit: jest.fn(),
    onApply: jest.fn(),
    ...overrides,
  } as Parameters<typeof SharedEndpointCard>[0];
  const view = render(<SharedEndpointCard {...props} />);
  return { props, view };
}

describe('SharedEndpointCard', () => {
  it("shows the shared workload endpoint with this Endpoint's own visibility", () => {
    renderCard();
    expect(screen.getByText('api')).toBeInTheDocument();
    expect(screen.getByText(/Project/)).toBeInTheDocument();
    expect(screen.queryByText(/External/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Endpoint orders-api-mesh · Ready/),
    ).toBeInTheDocument();
  });

  it('starts editing from the edit button', () => {
    const { props } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: /edit endpoint/i }));
    expect(props.onStartEdit).toHaveBeenCalled();
  });

  it("applies the row's fields to the row and the visibility and parameters to the Endpoint", () => {
    const { props, view } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: /edit endpoint/i }));
    view.rerender(<SharedEndpointCard {...props} editing />);

    fireEvent.change(screen.getByLabelText('Port'), {
      target: { value: '9091' },
    });
    fireEvent.click(screen.getByLabelText('Namespace'));
    fireEvent.click(screen.getByRole('button', { name: 'set path' }));
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(props.onApply).toHaveBeenCalledWith({
      name: 'api',
      row: expect.objectContaining({ port: 9091, visibility: ['external'] }),
      edit: {
        visibility: ['project', 'namespace'],
        parameters: { path: '/mesh' },
      },
    });
    expect(props.onEndEdit).toHaveBeenCalled();
  });

  it('refuses a name another workload endpoint has', () => {
    const { props, view } = renderCard({ isNameTaken: name => name === 'web' });
    fireEvent.click(screen.getByRole('button', { name: /edit endpoint/i }));
    view.rerender(<SharedEndpointCard {...props} editing />);

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'web' },
    });
    expect(
      screen.getByText("There's already an endpoint named web."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /save changes/i }),
    ).toBeDisabled();
  });

  it("can't be deleted on its own, and says how to remove it", () => {
    renderCard({ firstEndpoint: 'orders-api' });
    expect(screen.getByLabelText('Remove endpoint')).toBeDisabled();
    expect(
      screen.getByText(
        /Shares workload endpoint api with Endpoint orders-api, so it can't be deleted on its own\. Deleting the first api card removes the workload endpoint and every Endpoint on it/,
      ),
    ).toBeInTheDocument();
  });

  it("can't be edited while another card is being edited", () => {
    renderCard({ locked: true });
    expect(
      screen.getByRole('button', { name: /edit endpoint/i }),
    ).toBeDisabled();
  });
});
