import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import type {
  ReleaseBindingRevision,
  RollbackResponse,
} from '@openchoreo/backstage-plugin-common';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';
import { RollbackConfirmDialog } from './RollbackConfirmDialog';

const entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: { name: 'frontend', namespace: 'default' },
};
jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => ({ entity }),
}));

const makeRevision = (n: number): ReleaseBindingRevision =>
  ({
    metadata: { name: `frontend-development-r${n}` },
    spec: {
      revision: n,
      cause: 'Deploy',
      bindingSpec: {
        owner: { projectName: 'shop', componentName: 'frontend' },
        environment: 'development',
        releaseName: `frontend-v${n}`,
      },
    },
    status: { health: 'Healthy', active: false, knownGood: true },
  } as unknown as ReleaseBindingRevision);

const previewOf = (n: number): RollbackResponse => ({
  revisionName: `frontend-development-r${n}`,
  revisionDisplayName: `frontend-r${n}`,
  revision: n,
  targetRevision: n,
  revertedFrom: 4,
  bindingGeneration: 12,
  dryRun: true,
  changes: [],
  warnings: [],
});

/** A promise and the function that resolves it. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('RollbackConfirmDialog', () => {
  it('ignores a preview that arrives after the target changed', async () => {
    const r1 = deferred<RollbackResponse>();
    const client = {
      rollbackReleaseBinding: jest.fn(
        (_e: unknown, _b: string, target: number) =>
          target === 1 ? r1.promise : Promise.resolve(previewOf(target)),
      ),
    };
    const dialog = (target: ReleaseBindingRevision) => (
      <TestApiProvider apis={[[openChoreoClientApiRef, client]]}>
        <RollbackConfirmDialog
          open
          onClose={jest.fn()}
          bindingName="frontend-development"
          environmentName="Development"
          target={target}
          onRolledBack={jest.fn()}
        />
      </TestApiProvider>
    );

    const { rerender } = render(dialog(makeRevision(1)));
    rerender(dialog(makeRevision(2)));
    expect(
      await screen.findByText(/frontend-r2 becomes active again/),
    ).toBeInTheDocument();

    // r1's preview, requested first, answers last: it must not replace r2's.
    await act(async () => r1.resolve(previewOf(1)));
    expect(
      screen.getByText(/frontend-r2 becomes active again/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/frontend-r1/)).not.toBeInTheDocument();
  });

  // After a rollback the dialog closes, but stays on screen while it fades
  // out, with its target cleared. Its Roll back button must not send
  // another rollback (for revision 0) from there.
  it('sends no rollback from the dialog while it closes', async () => {
    const client = {
      rollbackReleaseBinding: jest.fn(
        (_e: unknown, _b: string, target: number, dryRun: boolean) =>
          Promise.resolve({ ...previewOf(target), dryRun }),
      ),
    };
    const Harness = () => {
      const [target, setTarget] = useState<ReleaseBindingRevision | null>(
        makeRevision(1),
      );
      return (
        <TestApiProvider apis={[[openChoreoClientApiRef, client]]}>
          <RollbackConfirmDialog
            open={target !== null}
            onClose={() => setTarget(null)}
            bindingName="frontend-development"
            environmentName="Development"
            target={target}
            onRolledBack={jest.fn()}
          />
        </TestApiProvider>
      );
    };
    render(<Harness />);
    await screen.findByText(/frontend-r1 becomes active again/);

    const rollBack = () =>
      screen.getByRole('button', { name: 'Roll back', hidden: true });
    await act(async () => {
      fireEvent.click(rollBack());
    });
    // The preview, the check at Confirm, then the apply.
    expect(client.rollbackReleaseBinding).toHaveBeenCalledTimes(3);

    // Closed and fading out: still rendered, but it sends nothing.
    expect(rollBack()).toBeDisabled();
    await act(async () => {
      fireEvent.click(rollBack());
    });
    expect(client.rollbackReleaseBinding).toHaveBeenCalledTimes(3);
    expect(
      client.rollbackReleaseBinding.mock.calls.map(c => c[2]),
    ).not.toContain(0);
  });

  it('asks again instead of applying when another revision became active since the preview', async () => {
    let active = 3;
    const client = {
      rollbackReleaseBinding: jest.fn(
        (_e: unknown, _b: string, target: number, dryRun: boolean) =>
          Promise.resolve({
            ...previewOf(target),
            revertedFrom: active,
            dryRun,
          }),
      ),
    };
    render(
      <TestApiProvider apis={[[openChoreoClientApiRef, client]]}>
        <RollbackConfirmDialog
          open
          onClose={jest.fn()}
          bindingName="frontend-development"
          environmentName="Development"
          target={makeRevision(1)}
          onRolledBack={jest.fn()}
        />
      </TestApiProvider>,
    );
    await screen.findByText(/frontend-r1 becomes active again/);

    active = 5; // a deploy landed after the preview
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Roll back' }));
    });
    expect(
      await screen.findByText(/Another revision became active \(5, was 3\)/),
    ).toBeInTheDocument();
    expect(client.rollbackReleaseBinding.mock.calls.map(c => c[3])).toEqual([
      true,
      true,
    ]); // the preview and the check: nothing applied

    // Confirming the new preview applies it.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Roll back' }));
    });
    expect(client.rollbackReleaseBinding.mock.calls.map(c => c[3])).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('applies the rollback only to the binding generation the user confirmed', async () => {
    const client = {
      rollbackReleaseBinding: jest.fn(
        (
          _e: unknown,
          _b: string,
          target: number,
          dryRun: boolean,
          _message?: string,
          _expectedGeneration?: number,
        ) => Promise.resolve({ ...previewOf(target), dryRun }),
      ),
    };
    render(
      <TestApiProvider apis={[[openChoreoClientApiRef, client]]}>
        <RollbackConfirmDialog
          open
          onClose={jest.fn()}
          bindingName="frontend-development"
          environmentName="Development"
          target={makeRevision(1)}
          onRolledBack={jest.fn()}
        />
      </TestApiProvider>,
    );
    await screen.findByText(/frontend-r1 becomes active again/);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Roll back' }));
    });
    const previews = client.rollbackReleaseBinding.mock.calls.filter(c => c[3]);
    expect(previews.every(c => c[5] === undefined)).toBe(true);
    const apply = client.rollbackReleaseBinding.mock.calls.find(c => !c[3]);
    expect(apply?.[5]).toBe(12);
  });

  it('asks again instead of applying when the binding changed since the preview, even with the same active revision', async () => {
    let generation = 12;
    const client = {
      rollbackReleaseBinding: jest.fn(
        (_e: unknown, _b: string, target: number, dryRun: boolean) =>
          Promise.resolve({
            ...previewOf(target),
            bindingGeneration: generation,
            dryRun,
          }),
      ),
    };
    render(
      <TestApiProvider apis={[[openChoreoClientApiRef, client]]}>
        <RollbackConfirmDialog
          open
          onClose={jest.fn()}
          bindingName="frontend-development"
          environmentName="Development"
          target={makeRevision(1)}
          onRolledBack={jest.fn()}
        />
      </TestApiProvider>,
    );
    await screen.findByText(/frontend-r1 becomes active again/);

    generation = 13; // a deploy no revision records yet
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Roll back' }));
    });
    expect(
      await screen.findByText(/The deployment changed since the preview/),
    ).toBeInTheDocument();
    expect(client.rollbackReleaseBinding.mock.calls.map(c => c[3])).toEqual([
      true,
      true,
    ]);
  });
  it('names the revision the server says the rollback replaces, not a stale active one', async () => {
    // The panel loaded its history while r4 was active; a deploy since made
    // r3 active, so the server's preview replaces r3.
    const client = {
      rollbackReleaseBinding: jest.fn(() =>
        Promise.resolve({ ...previewOf(1), revertedFrom: 3 }),
      ),
    };
    render(
      <TestApiProvider apis={[[openChoreoClientApiRef, client]]}>
        <RollbackConfirmDialog
          open
          onClose={jest.fn()}
          bindingName="frontend-development"
          environmentName="Development"
          target={makeRevision(1)}
          activeRevisionName="frontend-r4"
          onRolledBack={jest.fn()}
        />
      </TestApiProvider>,
    );
    expect(
      await screen.findByText(/replacing the active frontend-r3\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/frontend-r4/)).not.toBeInTheDocument();
  });
});
