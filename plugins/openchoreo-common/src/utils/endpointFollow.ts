/**
 * The rules a client follows to take a component's Endpoints with it when it
 * deploys or promotes the component (openchoreo #4997, "deploy and promote a
 * component's Endpoints with the component"). Suspending, undeploying and
 * redeploying leave the Endpoints' bindings as they are; removing the
 * component's deployment from an environment removes them. The Backstage
 * backend runs these rules; occ and MCP don't implement them yet.
 *
 * Only the Endpoints the deployed line of the component owns follow it:
 * `spec.owner.componentName` is the component and `spec.owner.releaseLineName`
 * the line (unset for the main line). Project-owned Endpoints never do.
 *
 * An Endpoint is bound in an environment only while the component release
 * running there has its workload endpoint (openchoreo review finding F19).
 * Deleting an Endpoint with its workload endpoint therefore removes it
 * environment by environment, as the release without it is deployed and
 * promoted, rather than everywhere at once. Until then the Endpoint is marked
 * deleted (`ENDPOINT_DELETED_ANNOTATION`): clients show it nowhere, unbind it
 * wherever the component is deployed or promoted, and delete it once it is
 * bound nowhere.
 */

/**
 * Marks an Endpoint deleted while it still leaves environments that run a
 * release with its workload endpoint. Set by clients, never by the controller.
 */
export const ENDPOINT_DELETED_ANNOTATION = 'openchoreo.dev/deleted';

/** Whether an Endpoint's annotations mark it deleted. */
export function isDeletedEndpoint(
  annotations: Record<string, string> | undefined,
): boolean {
  return annotations?.[ENDPOINT_DELETED_ANNOTATION] === 'true';
}

/** What happened to the component that its Endpoints follow. */
export type EndpointFollowAction =
  /** Deployed to the pipeline's first environment. */
  | 'deploy'
  /** Promoted from a source environment to the target. */
  | 'promote';

/** One owned Endpoint, as the rules need it. */
export interface FollowingEndpoint {
  name: string;
  /** `spec.autoDeploy`: the controller keeps it on the latest release in the first environment. */
  autoDeploy: boolean;
  /** `status.latestRelease.name`, once the controller has cut one. */
  latestRelease?: string;
  /** The EndpointRelease its binding in the source environment pins, on a promote. */
  sourceRelease?: string;
  /**
   * Whether the component release being deployed has the workload endpoint
   * the Endpoint routes to. Unknown (undefined) counts as yes.
   */
  inRelease?: boolean;
}

/** What to do with one owned Endpoint. */
export type EndpointFollowStep =
  | { endpoint: string; kind: 'bind'; releaseName: string }
  | { endpoint: string; kind: 'skip'; reason: 'autoDeploy' }
  | { endpoint: string; kind: 'unreleased' }
  /** Its workload endpoint isn't in the release: delete its binding, if any. */
  | { endpoint: string; kind: 'unbind' }
  /** Promote only: it has no binding in the source environment. */
  | { endpoint: string; kind: 'unboundInSource' };

/**
 * Decides how each owned Endpoint follows the component:
 * - deploy: bind its latest release, except an auto-deploying Endpoint,
 *   which the controller binds and keeps current (binding it here would
 *   race the controller);
 * - promote: bind the release its binding in the source environment pins,
 *   so the same Endpoint version moves with the component; auto deploy
 *   covers only the first environment, so every Endpoint is bound. One with
 *   no binding in the source never ran there, so it's reported
 *   unboundInSource rather than bound to its latest release: a promotion
 *   moves only what's verified (see `checkPromotion`, which clients run
 *   before promoting the component).
 * An Endpoint without a release to bind is reported unreleased. One whose
 * workload endpoint the deployed component release doesn't have is unbound
 * on either action, auto deploy or not: its routes would point at a port the
 * environment no longer serves.
 */
export function planEndpointFollow(
  action: EndpointFollowAction,
  endpoints: FollowingEndpoint[],
): EndpointFollowStep[] {
  return endpoints.map(endpoint => {
    if (endpoint.inRelease === false) {
      return { endpoint: endpoint.name, kind: 'unbind' };
    }
    if (action === 'deploy' && endpoint.autoDeploy) {
      return { endpoint: endpoint.name, kind: 'skip', reason: 'autoDeploy' };
    }
    if (action === 'promote' && !endpoint.sourceRelease) {
      return { endpoint: endpoint.name, kind: 'unboundInSource' };
    }
    const releaseName =
      action === 'promote' ? endpoint.sourceRelease : endpoint.latestRelease;
    return releaseName
      ? { endpoint: endpoint.name, kind: 'bind', releaseName }
      : { endpoint: endpoint.name, kind: 'unreleased' };
  });
}

/**
 * Why a promotion can't go ahead: the owned Endpoints that have no binding
 * in the source environment.
 */
export interface PromotionBlocker {
  componentName: string;
  targetEnvironment: string;
  sourceEnvironment: string;
  /** The Endpoints not deployed in the source environment, in order. */
  endpoints: string[];
}

/**
 * Checks that a promotion can take every Endpoint the line owns along: each
 * the promoted release routes to must have a binding in the source
 * environment; one whose workload endpoint the release doesn't have is
 * unbound by the promotion instead, so it needs none. Clients run this
 * before they promote the component, so a rejected promotion changes
 * nothing. Returns undefined when the promotion can go ahead.
 */
export function checkPromotion(
  request: Omit<PromotionBlocker, 'endpoints'>,
  endpoints: Pick<FollowingEndpoint, 'name' | 'sourceRelease' | 'inRelease'>[],
): PromotionBlocker | undefined {
  const missing = endpoints
    .filter(e => e.inRelease !== false && !e.sourceRelease)
    .map(e => e.name);
  return missing.length > 0 ? { ...request, endpoints: missing } : undefined;
}

/**
 * The message a client shows for a rejected promotion. It points only at the
 * Endpoint's Deploy tab: `occ endpoint promote` updates an existing binding
 * and can't create the missing one, and a component that's active in the
 * source environment has no redeploy to offer.
 */
export function promotionBlockedMessage(blocker: PromotionBlocker): string {
  const { componentName, targetEnvironment, sourceEnvironment, endpoints } =
    blocker;
  const which =
    endpoints.length === 1
      ? `Endpoint ${endpoints[0]} isn't`
      : `Endpoints ${listOf(endpoints)} aren't`;
  const it = endpoints.length === 1 ? 'it' : 'them';
  return (
    `Can't promote ${componentName} to ${targetEnvironment}: ${which} deployed in ${sourceEnvironment}. ` +
    `Deploy ${it} to ${sourceEnvironment} from the Endpoint's Deploy tab first, then promote.`
  );
}

function listOf(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * How a component's Endpoints followed it, for the client to report. An
 * Endpoint that didn't follow leaves the component as it is: the action
 * can simply be repeated.
 */
export interface EndpointFollowResult {
  /** Endpoints bound to the environment, with the release each pins. */
  bound: { endpoint: string; releaseName: string }[];
  /**
   * Endpoints whose binding in the environment was deleted: with the
   * component's deployment, or because the release has no workload endpoint
   * for them.
   */
  removed: string[];
  /** Endpoints left to the controller (auto deploy, on a deploy). */
  skipped: string[];
  /** Endpoints that didn't follow, and why. */
  failed: { endpoint: string; reason: string }[];
}

/** A result with nothing in it, for a component that owns no Endpoints. */
export function emptyEndpointFollowResult(): EndpointFollowResult {
  return { bound: [], removed: [], skipped: [], failed: [] };
}
