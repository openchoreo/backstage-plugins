import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TestApiProvider } from '@backstage/test-utils';
import { ResponseError } from '@backstage/errors';
import type { BindingRevision } from '@openchoreo/backstage-plugin-common';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';
import { DeleteRevisionDialog } from './DeleteRevisionDialog';

const entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: { name: 'frontend', namespace: 'default' },
};
jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => ({ entity }),
}));

const target = {
  metadata: { name: 'frontend-development-r2' },
  spec: {
    revision: 2,
    cause: 'Deploy',
    bindingSpec: {
      owner: { projectName: 'shop', componentName: 'frontend' },
      releaseName: 'frontend-v2',
    },
  },
  status: { health: 'Healthy', active: false },
} as unknown as BindingRevision;

const conflict = (message: string) =>
  ResponseError.fromResponse(
    new Response(
      JSON.stringify({
        error: { name: 'ConflictError', message, code: 'REVISION_PROTECTED' },
        response: { statusCode: 409 },
      }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    ),
  );

const renderDialog = (deleteRevision: jest.Mock) =>
  render(
    <TestApiProvider
      apis={[
        [
          openChoreoClientApiRef,
          { deleteReleaseBindingRevision: deleteRevision },
        ],
      ]}
    >
      <DeleteRevisionDialog
        open
        onClose={jest.fn()}
        bindingName="frontend-development"
        environmentName="Development"
        target={target}
        onDeleted={jest.fn()}
      />
    </TestApiProvider>,
  );

const deleteButton = () =>
  screen.getByRole('button', { name: 'Delete revision' });

describe('DeleteRevisionDialog', () => {
  it('explains in a tooltip that the deletion is being checked', async () => {
    const user = userEvent.setup();
    renderDialog(jest.fn(() => new Promise(() => {})));

    expect(deleteButton()).toBeDisabled();
    await user.hover(deleteButton().parentElement!);
    expect(
      await screen.findByRole('tooltip', {
        name: 'Checking that the revision can be deleted.',
      }),
    ).toBeInTheDocument();
  });

  it('shows why the server refused the deletion in a tooltip', async () => {
    const user = userEvent.setup();
    const refusal = await conflict(
      'frontend-development-r2 is the newest known-good revision.',
    );
    renderDialog(jest.fn().mockRejectedValue(refusal));

    expect(await screen.findByTestId('delete-refused')).toBeInTheDocument();
    expect(deleteButton()).toBeDisabled();
    await user.hover(deleteButton().parentElement!);
    expect(
      await screen.findByRole('tooltip', {
        name: 'frontend-development-r2 is the newest known-good revision.',
      }),
    ).toBeInTheDocument();
  });

  it('shows no tooltip once the revision can be deleted', async () => {
    const user = userEvent.setup();
    renderDialog(jest.fn().mockResolvedValue({}));

    await waitFor(() => expect(deleteButton()).toBeEnabled());
    await user.hover(deleteButton());
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
