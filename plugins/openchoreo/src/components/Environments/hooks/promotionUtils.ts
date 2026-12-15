import {
  deletedEndpointsOf,
  endpointReleaseChanges,
} from './endpointReleaseDiff';
import { Environment } from './useEnvironmentData';

/**
 * Check if source environment has already been promoted to target: the
 * target runs the source's component release and, for each of the
 * component's own Endpoints deployed in the source, the same Endpoint
 * release. A change to an Endpoint alone leaves the target behind, and
 * promoting the component takes the Endpoint's release along with it. So
 * does an Endpoint marked deleted that the target still has bound: promoting
 * again removes it (see `endpointReleaseChanges`).
 */
export function isAlreadyPromoted(
  sourceEnv: Environment,
  targetEnvName: string,
  allEnvironments: Environment[],
): boolean {
  const targetEnv = allEnvironments.find(e => e.name === targetEnvName);

  if (!sourceEnv.deployment.releaseName || !targetEnv?.deployment.releaseName) {
    return false;
  }

  if (sourceEnv.deployment.releaseName !== targetEnv.deployment.releaseName) {
    return false;
  }

  // Endpoint releases that couldn't be read aren't known to match: keep the
  // promotion available rather than call it done.
  if (sourceEnv.endpointReleasesUnknown || targetEnv.endpointReleasesUnknown) {
    return false;
  }

  return (
    endpointReleaseChanges(
      sourceEnv.endpointReleases,
      targetEnv.endpointReleases,
      deletedEndpointsOf(sourceEnv, targetEnv),
    ).length === 0
  );
}
