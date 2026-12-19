import type { ReactNode } from 'react';
import {
  useProjectReleaseBindingDeleteRevisionPermission,
  useProjectReleaseBindingRollbackPermission,
  useProjectUpdatePermission,
} from '@openchoreo/backstage-plugin-react';
import type { ProjectEnvironment } from '../../api/OpenChoreoClientApi';
import { BindingRevisionHistoryProvider } from '../Environments/components/RevisionHistorySection';
import { useProjectEnvironmentsContext } from './ProjectEnvironmentsContext';

export interface ProjectRevisionHistoryProviderProps {
  env: ProjectEnvironment;
  /** Changed by the panel's Refresh action to reload the revision list. */
  refreshKey?: number;
  children: ReactNode;
}

const BoundProjectRevisionHistoryProvider = ({
  env,
  refreshKey,
  children,
}: ProjectRevisionHistoryProviderProps) => {
  const { refetch } = useProjectEnvironmentsContext();
  // ABAC env-aware perms key on the K8s resource name, as elsewhere here.
  const envResourceName = env.resourceName ?? env.name;
  const { canRollback, deniedTooltip } =
    useProjectReleaseBindingRollbackPermission(envResourceName);
  const { canDeleteRevision, deniedTooltip: deleteDeniedTooltip } =
    useProjectReleaseBindingDeleteRevisionPermission(envResourceName);
  const {
    canUpdate,
    loading: updateLoading,
    updateDeniedTooltip,
  } = useProjectUpdatePermission();

  return (
    <BindingRevisionHistoryProvider
      kind="project"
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
 * Provides the revision history of the environment's ProjectReleaseBinding
 * to the Project deploy panel's Revision row and Roll back action, as the
 * Component and Resource panels do. An environment without a binding has no
 * history: children render without it.
 *
 * Rolling a project back re-applies an older ProjectRelease to the project's
 * namespace, so the rollback preview warns (ResourcesRemoved) about resources
 * only the current release declares. A revision whose ProjectRelease was
 * deleted is reported by the preview (RELEASE_DELETED) rather than up front.
 */
export const ProjectRevisionHistoryProvider = (
  props: ProjectRevisionHistoryProviderProps,
) =>
  props.env.bindingName ? (
    // Keyed by binding so another environment starts from fresh dialogs.
    <BoundProjectRevisionHistoryProvider
      key={props.env.bindingName}
      {...props}
    />
  ) : (
    <>{props.children}</>
  );
