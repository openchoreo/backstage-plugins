import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { alertApiRef } from '@backstage/core-plugin-api';
import { createQueryWrapper } from '@openchoreo/test-utils';
import type {
  ProjectReleaseBindingRevision,
  RollbackResponse,
} from '@openchoreo/backstage-plugin-common';
import YAML from 'yaml';
import {
  openChoreoClientApiRef,
  type ProjectEnvironment,
} from '../../api/OpenChoreoClientApi';
import { ProjectRevisionHistoryProvider } from './ProjectRevisionHistoryProvider';
import {
  RevisionInfoRow,
  RollbackAction,
} from '../Environments/components/RevisionHistorySection';

const entity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'System',
  metadata: { name: 'shop', namespace: 'default' },
};
jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => ({ entity }),
}));

const mockRefetch = jest.fn();
jest.mock('./ProjectEnvironmentsContext', () => ({
  useProjectEnvironmentsContext: () => ({ refetch: mockRefetch }),
}));

const mockPermission = { canRollback: true, loading: false, deniedTooltip: '' };
const mockProjectPermissionEnv = jest.fn();
const mockOtherPermission = jest.fn();
jest.mock('@openchoreo/backstage-plugin-react', () => ({
  ...jest.requireActual('@openchoreo/backstage-plugin-react'),
  useProjectReleaseBindingRollbackPermission: (env: string) => {
    mockProjectPermissionEnv(env);
    return mockPermission;
  },
  useProjectReleaseBindingDeleteRevisionPermission: () => ({
    canDeleteRevision: true,
    loading: false,
    deniedTooltip: '',
  }),
  useProjectUpdatePermission: () => ({
    canUpdate: true,
    loading: false,
    updateDeniedTooltip: '',
  }),
  useReleaseBindingRollbackPermission: (env: string) => {
    mockOtherPermission(env);
    return mockPermission;
  },
  useResourceReleaseBindingRollbackPermission: (env: string) => {
    mockOtherPermission(env);
    return mockPermission;
  },
}));

jest.mock('@openchoreo/backstage-design-system', () => ({
  ...jest.requireActual('@openchoreo/backstage-design-system'),
  YamlViewer: ({ value }: { value: string }) => (
    <pre data-testid="yaml-viewer">{value}</pre>
  ),
}));

const hoursAgo = (h: number) =>
  new Date(Date.now() - h * 3600 * 1000).toISOString();

const makeRevision = (
  n: number,
  opts: { active?: boolean; knownGood?: boolean; health?: string } = {},
): ProjectReleaseBindingRevision =>
  ({
    apiVersion: 'openchoreo.dev/v1alpha1',
    kind: 'ProjectReleaseBindingRevision',
    metadata: {
      name: `shop-development-r${n}`,
      creationTimestamp: hoursAgo(10 - n),
    },
    spec: {
      revision: n,
      cause: 'Deploy',
      snapshotHash: `hash-${n}`,
      bindingSpec: {
        owner: { projectName: 'shop' },
        environment: 'development',
        projectRelease: `shop-v${n}`,
      },
    },
    status: {
      health: opts.health ?? 'Healthy',
      active: opts.active ?? false,
      knownGood: opts.knownGood ?? true,
    },
  } as unknown as ProjectReleaseBindingRevision);

const env: ProjectEnvironment = {
  name: 'Development',
  resourceName: 'development',
  bindingName: 'shop-development',
  projectRelease: 'shop-v2',
  status: 'Ready',
};

const history = () => [makeRevision(1), makeRevision(2, { active: true })];

const removed =
  'ProjectRelease "shop-v1" does not declare 1 resource template that "shop-v2" does ("cache"); the rollback removes what it rendered from the project\'s namespace';

const preview: RollbackResponse = {
  revisionName: 'shop-development-r1',
  revisionDisplayName: 'shop-r1',
  revision: 1,
  targetRevision: 1,
  revertedFrom: 2,
  dryRun: true,
  bindingGeneration: 7,
  changes: [{ field: 'projectRelease', current: 'shop-v2', target: 'shop-v1' }],
  warnings: [{ code: 'ResourcesRemoved', message: removed }],
} as RollbackResponse;

function setup(client: Record<string, jest.Mock>) {
  const alertApi = { post: jest.fn(), alert$: jest.fn() };
  const wrapper = createQueryWrapper([
    [
      openChoreoClientApiRef,
      {
        getBindingRevisionHistoryLimit: jest
          .fn()
          .mockResolvedValue({ bindingLimit: null, environmentLimit: null }),
        ...client,
      },
    ],
    [alertApiRef, alertApi],
  ]);
  const ui = (refreshKey: number) => (
    <ProjectRevisionHistoryProvider env={env} refreshKey={refreshKey}>
      <RevisionInfoRow />
      <RollbackAction />
    </ProjectRevisionHistoryProvider>
  );
  const { rerender } = render(ui(0), { wrapper });
  return { alertApi, refresh: (key: number) => rerender(ui(key)) };
}

type User = ReturnType<typeof userEvent.setup>;

// The panel's Roll back action, in the Actions section.
const rollbackAction = () =>
  screen.getByRole('button', { name: /^Roll back$/ });

const expectActiveRevision = async (name: string) => {
  await waitFor(() =>
    expect(screen.getByTestId('active-revision-name')).toHaveTextContent(name),
  );
};

// Opens the Revision Browser from Roll back once the revisions are loaded.
const openBrowser = async (user: User) => {
  await waitFor(() => expect(rollbackAction()).toBeEnabled());
  await user.click(rollbackAction());
  return screen.findByRole('dialog', { name: /Select revision/ });
};

jest.setTimeout(15000);

describe('ProjectRevisionHistoryProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPermission.canRollback = true;
    mockPermission.deniedTooltip = '';
  });

  it('lists the project binding revisions through the project endpoint and permission', async () => {
    const listProjectReleaseBindingRevisions = jest
      .fn()
      .mockResolvedValue(history());
    setup({ listProjectReleaseBindingRevisions });

    await expectActiveRevision('shop-r2');
    expect(listProjectReleaseBindingRevisions).toHaveBeenCalledWith(
      entity,
      'development',
      'shop-development',
    );
    expect(mockProjectPermissionEnv).toHaveBeenCalledWith('development');
    expect(mockOtherPermission).not.toHaveBeenCalled();
  });

  it('reloads the revisions when the panel is refreshed', async () => {
    const listProjectReleaseBindingRevisions = jest
      .fn()
      .mockResolvedValue(history());
    const { refresh } = setup({ listProjectReleaseBindingRevisions });
    await expectActiveRevision('shop-r2');
    const reads = listProjectReleaseBindingRevisions.mock.calls.length;

    refresh(1);
    await waitFor(() =>
      expect(
        listProjectReleaseBindingRevisions.mock.calls.length,
      ).toBeGreaterThan(reads),
    );
  });

  it('previews the ResourcesRemoved warning and applies the rollback with a reason', async () => {
    const user = userEvent.setup();
    // The dialog may fetch the preview more than once: answer by dryRun.
    const rollbackProjectReleaseBinding = jest
      .fn()
      .mockImplementation((_e, _b, _r, dryRun: boolean) =>
        Promise.resolve({ ...preview, dryRun }),
      );
    setup({
      listProjectReleaseBindingRevisions: jest
        .fn()
        .mockResolvedValue(history()),
      rollbackProjectReleaseBinding,
    });

    await openBrowser(user);
    await user.click(await screen.findByTestId('browser-revision-1'));
    await user.click(screen.getByRole('button', { name: 'Roll back to r1' }));
    const dialog = await screen.findByRole('dialog', {
      name: /^Roll back Development to/,
    });

    expect(rollbackProjectReleaseBinding).toHaveBeenCalledWith(
      entity,
      'shop-development',
      1,
      true,
    );
    expect(await within(dialog).findByText(/ResourcesRemoved/)).toBeVisible();
    expect(within(dialog).getByText(/\("cache"\)/)).toBeVisible();

    await user.type(
      within(dialog).getByRole('textbox', { name: /Reason/ }),
      'shop-v2 broke the cache',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Roll back' }));

    await waitFor(() =>
      expect(rollbackProjectReleaseBinding).toHaveBeenLastCalledWith(
        entity,
        'shop-development',
        1,
        false,
        'shop-v2 broke the cache',
        7,
      ),
    );
    await waitFor(() => expect(mockRefetch).toHaveBeenCalled());
  });

  it('shows the revision as a ProjectReleaseBindingRevision in the Revision Browser', async () => {
    const user = userEvent.setup();
    setup({
      listProjectReleaseBindingRevisions: jest
        .fn()
        .mockResolvedValue(history()),
    });

    await openBrowser(user);

    const view = YAML.parse(
      (await screen.findByTestId('yaml-viewer')).textContent!,
    );
    expect(view.kind).toBe('ProjectReleaseBindingRevision');
    expect(view.spec.bindingSpec.projectRelease).toBe('shop-v2');
  });

  it('disables rolling back without the project rollback permission', async () => {
    mockPermission.canRollback = false;
    mockPermission.deniedTooltip =
      'You do not have permission to roll back the project in development';
    const user = userEvent.setup();
    setup({
      listProjectReleaseBindingRevisions: jest
        .fn()
        .mockResolvedValue(history()),
    });

    await expectActiveRevision('shop-r2');
    expect(rollbackAction()).toBeDisabled();
    await user.hover(rollbackAction().parentElement!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'You do not have permission to roll back the project in development',
    );
  });
});
