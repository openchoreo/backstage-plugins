import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import {
  openchoreoProjectReleaseBindingDeleteRevisionPermission,
  openchoreoProjectReleaseBindingRollbackPermission,
} from '@openchoreo/backstage-plugin-common';
import { useEnvScopedPermission } from './useEnvScopedPermission';
import type { UseBindingRevisionDeletePermissionResult } from './useBindingRevisionDeletePermission';

/**
 * Result of the useProjectReleaseBindingRollbackPermission hook.
 */
export interface UseProjectReleaseBindingRollbackPermissionResult {
  /** Whether the user may roll the project release binding back */
  canRollback: boolean;
  /** Whether the permission check is still loading */
  loading: boolean;
  /** Tooltip message to show when permission is denied (empty when allowed/loading) */
  deniedTooltip: string;
}

/**
 * Hook for checking `projectreleasebinding:rollback` on the current System
 * (project) entity, optionally scoped to an environment for ABAC
 * `resource.environment` CEL constraints. Gates the Roll back action in the
 * project's revision history.
 *
 * Must be used within an EntityProvider context.
 */
export const useProjectReleaseBindingRollbackPermission = (
  environment?: string,
): UseProjectReleaseBindingRollbackPermissionResult => {
  const { entity } = useEntity();
  const { allowed, loading } = useEnvScopedPermission({
    permission: openchoreoProjectReleaseBindingRollbackPermission,
    resourceRef: stringifyEntityRef(entity),
    environment,
  });

  let deniedTooltip = '';
  if (!allowed && !loading) {
    deniedTooltip = environment
      ? `You do not have permission to roll back the project in ${environment}`
      : 'You do not have permission to roll back the project';
  }

  // While a new environment is checked, the previous environment's result may
  // still be reported: roll back only once this one is known.
  return { canRollback: allowed && !loading, loading, deniedTooltip };
};

/**
 * Hook for checking `projectreleasebinding:delete-revision` on the current
 * System (project) entity, optionally scoped to an environment. Gates the
 * Delete action in the project's Revision Browser.
 *
 * Must be used within an EntityProvider context.
 */
export const useProjectReleaseBindingDeleteRevisionPermission = (
  environment?: string,
): UseBindingRevisionDeletePermissionResult => {
  const { entity } = useEntity();
  const { allowed, loading } = useEnvScopedPermission({
    permission: openchoreoProjectReleaseBindingDeleteRevisionPermission,
    resourceRef: stringifyEntityRef(entity),
    environment,
  });

  let deniedTooltip = '';
  if (!allowed && !loading) {
    deniedTooltip = environment
      ? `You do not have permission to delete revisions in ${environment}`
      : 'You do not have permission to delete revisions';
  }

  return { canDeleteRevision: allowed && !loading, loading, deniedTooltip };
};
