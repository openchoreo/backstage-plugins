import { Entity, stringifyEntityRef } from '@backstage/catalog-model';
import { useApi, discoveryApiRef } from '@backstage/core-plugin-api';
import { openChoreoFetchApiRef } from '@openchoreo/backstage-plugin-react';
import { ModelsBuild } from '@openchoreo/backstage-plugin-common';
import {
  useOpenChoreoQuery,
  useReleaseLine,
} from '@openchoreo/backstage-plugin-react';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';
import { isFromSourceComponent } from '../../../utils/componentUtils';
import { isNotFoundError } from '../../../utils/errorUtils';

export type ReleaseReadinessAlertSeverity = 'error' | 'warning' | 'info';

export interface UseReleaseReadinessResult {
  loading: boolean;
  /** A background refresh is in flight while data is already on screen. */
  isRefetching: boolean;
  refetch: () => void;
  /** True when a release can be created (workload exists and any required build succeeded). */
  canCreateRelease: boolean;
  /** When canCreateRelease is false, a human-readable reason. */
  alertMessage: string | null;
  alertSeverity: ReleaseReadinessAlertSeverity;
  needsFirstBuild: boolean;
  showBuildLink: boolean;
  isWorkloadMissing: boolean;
  isFromSource: boolean;
}

/**
 * Determines whether a component is ready for a new release.
 *
 * Shared gating logic so the "Create release" and "Edit workload" entry points
 * stay in sync.
 */
export const useReleaseReadiness = (
  entity: Entity,
): UseReleaseReadinessResult => {
  const discovery = useApi(discoveryApiRef);
  const fetchApi = useApi(openChoreoFetchApiRef);
  const client = useApi(openChoreoClientApiRef);
  const { releaseLine } = useReleaseLine();
  const entityRef = stringifyEntityRef(entity);
  const isFromSource = isFromSourceComponent(entity);

  const {
    data: hasWorkload,
    error: workloadError,
    loading: workloadLoading,
    isRefetching: workloadRefetching,
    refetch: refetchWorkload,
  } = useOpenChoreoQuery<boolean>(
    ['release-readiness', 'workload', entityRef, releaseLine ?? ''],
    () =>
      client
        .fetchWorkloadInfo(entity, releaseLine)
        .then(() => true)
        .catch(error => {
          if (isNotFoundError(error)) return false;
          throw error;
        }),
  );

  const {
    data: builds,
    error: buildsError,
    loading: buildsLoading,
    isRefetching: buildsRefetching,
    refetch: refetchBuilds,
  } = useOpenChoreoQuery<ModelsBuild[]>(
    ['release-readiness', 'builds', entityRef, releaseLine ?? ''],
    async () => {
      const componentName = entity.metadata.name;
      const projectName =
        entity.metadata.annotations?.['openchoreo.io/project'];
      const namespaceName =
        entity.metadata.annotations?.['openchoreo.io/namespace'];
      if (!projectName || !namespaceName || !componentName) {
        throw new Error(
          'Component identity is missing from the catalog entity.',
        );
      }
      const baseUrl = await discovery.getBaseUrl('openchoreo');
      // Only this line's builds count: a line's workload comes from its own builds.
      const params = new URLSearchParams({
        componentName,
        projectName,
        namespaceName,
      });
      if (releaseLine) params.set('releaseLine', releaseLine);
      const response = await fetchApi.fetch(`${baseUrl}/builds?${params}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      const history = await response.json();
      if (!Array.isArray(history)) {
        throw new Error('Expected a list of builds.');
      }
      return history;
    },
    { enabled: isFromSource },
  );

  const hasBuilds = Boolean(builds?.length);
  // A workflow can create the workload without annotating the run with its image.
  const hasSuccessfulBuild =
    builds?.some(build => build.status === 'Succeeded' || !!build.image) ??
    false;
  const hasActiveBuild =
    builds?.some(
      build => build.status === 'Pending' || build.status === 'Running',
    ) ?? false;
  const loading = workloadLoading || buildsLoading;
  const isRefetching = workloadRefetching || buildsRefetching;
  let lookupErrorMessage: string | null = null;
  if (workloadError) {
    lookupErrorMessage = 'Unable to check the workload. Refresh to try again.';
  } else if (isFromSource && buildsError) {
    lookupErrorMessage = 'Unable to load build history. Refresh to try again.';
  }
  const isWorkloadMissing = !workloadError && hasWorkload === false;
  const needsFirstBuild =
    !loading &&
    !lookupErrorMessage &&
    isFromSource &&
    isWorkloadMissing &&
    builds?.length === 0;
  const showBuildLink =
    needsFirstBuild ||
    (!loading &&
      !lookupErrorMessage &&
      isFromSource &&
      hasBuilds &&
      !hasSuccessfulBuild);

  const canCreateRelease =
    !loading &&
    !lookupErrorMessage &&
    hasWorkload === true &&
    (!isFromSource || hasSuccessfulBuild);

  const alertMessage: string | null = (() => {
    if (loading) return null;
    if (lookupErrorMessage) return lookupErrorMessage;
    if (needsFirstBuild) {
      return 'Run a build to create the workload for this component.';
    }
    if (isFromSource) {
      if (!hasBuilds) {
        return 'Build your application first to generate a container image.';
      }
      if (!hasSuccessfulBuild) {
        if (hasActiveBuild) {
          return 'A build is queued or running. Check its status before creating a release.';
        }
        return 'No successful build yet. Check the build status or retry a failed run.';
      }
      if (hasSuccessfulBuild && !hasWorkload) {
        return 'Workload configuration was not created automatically. Please re-run the build workflow or contact support.';
      }
    }
    if (!hasWorkload) {
      return 'Configure your workload to enable deployment.';
    }
    return null;
  })();

  const alertSeverity: ReleaseReadinessAlertSeverity = (() => {
    if (loading) return 'info';
    if (lookupErrorMessage) return 'error';
    if (isFromSource && hasSuccessfulBuild && !hasWorkload) return 'error';
    if (isFromSource && !hasSuccessfulBuild) {
      return hasActiveBuild ? 'info' : 'warning';
    }
    return 'info';
  })();

  return {
    loading,
    isRefetching,
    refetch: () => {
      void refetchWorkload();
      if (isFromSource) void refetchBuilds();
    },
    canCreateRelease,
    alertMessage,
    alertSeverity,
    needsFirstBuild,
    showBuildLink,
    isWorkloadMissing,
    isFromSource,
  };
};
