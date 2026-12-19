import {
  useProjectReleaseBindingDeleteRevisionPermission,
  useProjectReleaseBindingRollbackPermission,
  useProjectUpdatePermission,
} from '@openchoreo/backstage-plugin-react';
import type { ProjectEnvironment } from '../../api/OpenChoreoClientApi';
import { BindingRevisionHistory } from '../Environments/components/BindingRevisionHistory';
import { useProjectEnvironmentDetailPanelStyles } from './styles';
import { useProjectEnvironmentsContext } from './ProjectEnvironmentsContext';

export interface ProjectRevisionHistorySectionProps {
  env: ProjectEnvironment;
}

/**
 * The revision history of the environment's ProjectReleaseBinding in the
 * Project deploy view, sharing the Component view's picker, Revision Browser
 * and rollback confirmation.
 *
 * Rolling a project back re-applies an older ProjectRelease to the project's
 * namespace, so the rollback preview warns (ResourcesRemoved) about resources
 * only the current release declares. A revision whose ProjectRelease was
 * deleted is reported by the preview (RELEASE_DELETED) rather than up front.
 */
export const ProjectRevisionHistorySection = ({
  env,
}: ProjectRevisionHistorySectionProps) => {
  const classes = useProjectEnvironmentDetailPanelStyles();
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
    <BindingRevisionHistory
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
      className={classes.section}
    />
  );
};
