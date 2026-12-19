import { renderHook } from '@testing-library/react';
import {
  useProjectReleaseBindingDeleteRevisionPermission,
  useProjectReleaseBindingRollbackPermission,
} from './useProjectReleaseBindingRevisionPermissions';

jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => ({
    entity: {
      apiVersion: 'backstage.io/v1alpha1',
      kind: 'System',
      metadata: { name: 'shop', namespace: 'default' },
    },
  }),
}));

const mockEnvScoped = jest.fn();
jest.mock('./useEnvScopedPermission', () => ({
  useEnvScopedPermission: (args: unknown) => mockEnvScoped(args),
}));

describe('project release binding revision permissions', () => {
  beforeEach(() => jest.clearAllMocks());

  it('checks projectreleasebinding rollback on the project, scoped to the environment', () => {
    mockEnvScoped.mockReturnValue({ allowed: true, loading: false });
    const { result } = renderHook(() =>
      useProjectReleaseBindingRollbackPermission('development'),
    );

    expect(result.current).toEqual({
      canRollback: true,
      loading: false,
      deniedTooltip: '',
    });
    expect(mockEnvScoped).toHaveBeenCalledWith(
      expect.objectContaining({
        permission: expect.objectContaining({
          name: 'openchoreo.projectreleasebinding.rollback',
        }),
        resourceRef: 'system:default/shop',
        environment: 'development',
      }),
    );
  });

  it('denies rolling back with a tooltip naming the environment', () => {
    mockEnvScoped.mockReturnValue({ allowed: false, loading: false });
    const { result } = renderHook(() =>
      useProjectReleaseBindingRollbackPermission('production'),
    );

    expect(result.current.canRollback).toBe(false);
    expect(result.current.deniedTooltip).toBe(
      'You do not have permission to roll back the project in production',
    );
  });

  it('does not allow rolling back while the check is loading', () => {
    mockEnvScoped.mockReturnValue({ allowed: true, loading: true });
    const { result } = renderHook(() =>
      useProjectReleaseBindingRollbackPermission('development'),
    );

    expect(result.current.canRollback).toBe(false);
    expect(result.current.deniedTooltip).toBe('');
  });

  it('checks projectreleasebinding delete-revision on the project', () => {
    mockEnvScoped.mockReturnValue({ allowed: false, loading: false });
    const { result } = renderHook(() =>
      useProjectReleaseBindingDeleteRevisionPermission('development'),
    );

    expect(result.current.canDeleteRevision).toBe(false);
    expect(result.current.deniedTooltip).toBe(
      'You do not have permission to delete revisions in development',
    );
    expect(mockEnvScoped).toHaveBeenCalledWith(
      expect.objectContaining({
        permission: expect.objectContaining({
          name: 'openchoreo.projectreleasebinding.deleterevision',
        }),
      }),
    );
  });
});
