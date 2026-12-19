import type { StatusType } from '@openchoreo/backstage-design-system';
import type { ResourceEnvironment } from '../../api/OpenChoreoClientApi';

/**
 * Maps a ResourceEnvironment's binding state to a StatusBadge variant.
 * Shared by the canvas tile and the detail panel header so the same
 * env always renders the same badge in both places.
 *
 * While the Resource is being deleted its bindings are torn down too, so a
 * binding's last reported status (often still Ready) no longer means the
 * deployment is live: it renders as pending instead of active.
 */
export function deriveResourceEnvBadgeStatus(
  env: ResourceEnvironment,
  resourceDeleting = false,
): StatusType {
  if (!env.bindingName) return 'not-deployed';
  if (resourceDeleting) return 'pending';
  if (env.status === 'Ready') return 'active';
  if (env.status === 'Failed') return 'failed';
  if (env.status === 'NotReady') return 'pending';
  return 'unknown';
}

/** Badge label override for an env, or undefined for the status default. */
export function deriveResourceEnvBadgeLabel(
  env: ResourceEnvironment,
  resourceDeleting = false,
): string | undefined {
  return env.bindingName && resourceDeleting ? 'Deleting' : undefined;
}
