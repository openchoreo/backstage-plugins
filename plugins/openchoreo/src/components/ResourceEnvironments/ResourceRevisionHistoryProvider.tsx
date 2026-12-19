import type { ReactNode } from 'react';
import {
  useResourceReleaseBindingDeleteRevisionPermission,
  useResourceReleaseBindingRollbackPermission,
  useResourceReleaseBindingUpdatePermission,
} from '@openchoreo/backstage-plugin-react';
import type { ResourceEnvironment } from '../../api/OpenChoreoClientApi';
import { BindingRevisionHistoryProvider } from '../Environments/components/RevisionHistorySection';
import { useResourceEnvironmentsContext } from './ResourceEnvironmentsContext';

export interface ResourceRevisionHistoryProviderProps {
  env: ResourceEnvironment;
  /** Changed by the panel's Refresh action to reload the revision list. */
  refreshKey?: number;
  children: ReactNode;
}

const BoundResourceRevisionHistoryProvider = ({
  env,
  refreshKey,
  children,
}: ResourceRevisionHistoryProviderProps) => {
  const { refetch } = useResourceEnvironmentsContext();
  // ABAC env-aware perms key on the K8s resource name, as elsewhere here.
  const envResourceName = env.resourceName ?? env.name;
  const { canRollback, deniedTooltip } =
    useResourceReleaseBindingRollbackPermission(envResourceName);
  const { canDeleteRevision, deniedTooltip: deleteDeniedTooltip } =
    useResourceReleaseBindingDeleteRevisionPermission(envResourceName);
  const {
    canUpdate,
    loading: updateLoading,
    deniedTooltip: updateDeniedTooltip,
  } = useResourceReleaseBindingUpdatePermission(envResourceName);

  return (
    <BindingRevisionHistoryProvider
      kind="resource"
      environmentName={env.name}
      envResourceName={envResourceName}
      bindingName={env.bindingName!}
      releaseNames={null}
      canRollback={canRollback}
      deniedTooltip={deniedTooltip}
      canDeleteRevision={canDeleteRevision}
      deleteDeniedTooltip={deleteDeniedTooltip}
      canUpdateBinding={canUpdate && !updateLoading}
      updateDeniedTooltip={updateDeniedTooltip}
      onRolledBack={() => void refetch()}
      refreshKey={refreshKey}
    >
      {children}
    </BindingRevisionHistoryProvider>
  );
};

/**
 * Provides the revision history of the environment's ResourceReleaseBinding
 * to the Resource deploy panel's Revision row and Roll back action, as the
 * Component panel does. An environment without a binding has no history:
 * children render without it.
 *
 * The resource's releases are not listed here, so a revision whose
 * ResourceRelease was deleted is not marked up front; the rollback preview
 * reports it (RELEASE_DELETED) instead.
 */
export const ResourceRevisionHistoryProvider = (
  props: ResourceRevisionHistoryProviderProps,
) =>
  props.env.bindingName ? (
    // Keyed by binding so another environment starts from fresh dialogs.
    <BoundResourceRevisionHistoryProvider
      key={props.env.bindingName}
      {...props}
    />
  ) : (
    <>{props.children}</>
  );
