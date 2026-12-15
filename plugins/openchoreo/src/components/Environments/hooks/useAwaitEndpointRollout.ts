import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * After a UI save that changes the component's own Endpoints, the
 * controller cuts a new EndpointRelease and auto-deploys it to the first
 * environment a few seconds later. The component's binding doesn't change,
 * so the deploy view's NotReady polling never starts, and the refetch on
 * return lands before the new Endpoint release is bound: the first
 * environment would keep showing "Promoted" until the page is reloaded.
 *
 * This hook polls the environment list for a bounded window, until each
 * Endpoint the save created or updated is bound in the first environment to
 * a release other than the one it had at save time.
 *
 * Scope: UI-triggered saves only, like `useAwaitNewRelease`.
 */

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 30000;

interface UseAwaitEndpointRolloutArgs {
  /**
   * The release each of the component's own Endpoints is bound to in the
   * first environment, by Endpoint name (`Environment.endpointReleases`).
   */
  endpointReleases: Record<string, string> | undefined;
  /**
   * Whether the environment list has loaded. Until it has, `endpointReleases`
   * says nothing, so it can't be the baseline a rollout is measured against.
   */
  loaded: boolean;
  /** Re-read the environment list, which carries `endpointReleases`. */
  refetchEnvironments: () => void;
}

interface UseAwaitEndpointRolloutResult {
  /** True while polling after a save that changed Endpoints. */
  awaitingEndpointRollout: boolean;
  /**
   * Call right after a save that changed the component's Endpoints, with
   * the Endpoints it created or updated. Captures the first environment's
   * Endpoint releases as the baseline (or the first ones to load, if they
   * haven't yet) and polls until each of those Endpoints is bound to a
   * release other than its baseline one. Without names, any change ends the
   * wait.
   */
  beginAwaitingEndpointRollout: (changedEndpoints?: string[]) => void;
}

const keyOf = (releases: Record<string, string> | undefined) =>
  JSON.stringify(
    Object.entries(releases ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  );

/**
 * Whether the save's Endpoints have rolled out: each one it created or
 * updated is bound to a release other than its baseline one. Endpoints it
 * removed aren't waited for: they leave the list at once.
 */
function rolledOut(
  baseline: Record<string, string>,
  now: Record<string, string>,
  changedEndpoints: string[] | undefined,
): boolean {
  if (!changedEndpoints) return keyOf(now) !== keyOf(baseline);
  return changedEndpoints.every(
    name => now[name] !== undefined && now[name] !== baseline[name],
  );
}

export const useAwaitEndpointRollout = ({
  endpointReleases,
  loaded,
  refetchEnvironments,
}: UseAwaitEndpointRolloutArgs): UseAwaitEndpointRolloutResult => {
  const [awaiting, setAwaiting] = useState(false);
  // Baseline and the Endpoints waited for in refs: only `awaiting` should
  // (re)start the polling effect. A null baseline is one still to load.
  const baselineRef = useRef<Record<string, string> | null>(null);
  const changedRef = useRef<string[] | undefined>(undefined);
  const current = keyOf(endpointReleases);
  const releasesRef = useRef(endpointReleases);
  releasesRef.current = endpointReleases;
  // The latest refetch in a ref too: callers may pass a new function on
  // every render (the query's refetch wrapper is), and each poll re-renders
  // them. Restarting the effect then would restart the 30s deadline on
  // every poll, so it would never be reached.
  const refetchRef = useRef(refetchEnvironments);
  refetchRef.current = refetchEnvironments;

  const beginAwaitingEndpointRollout = useCallback(
    (changedEndpoints?: string[]) => {
      if (changedEndpoints && changedEndpoints.length === 0) return;
      baselineRef.current = loaded ? { ...(releasesRef.current ?? {}) } : null;
      changedRef.current = changedEndpoints;
      setAwaiting(true);
    },
    [loaded],
  );

  // Take the first releases to load as the baseline if there was none yet;
  // stop once the save's Endpoints have rolled out.
  useEffect(() => {
    if (!awaiting || !loaded) return;
    const now = releasesRef.current ?? {};
    if (baselineRef.current === null) {
      baselineRef.current = { ...now };
      return;
    }
    if (rolledOut(baselineRef.current, now, changedRef.current)) {
      setAwaiting(false);
    }
  }, [awaiting, loaded, current]);

  // While awaiting, refetch the environment list every 2s; give up 30s
  // after the wait began, so a stuck controller, or a save whose Endpoints
  // nothing deploys, doesn't poll forever.
  useEffect(() => {
    if (!awaiting) return undefined;
    const intervalId = setInterval(
      () => refetchRef.current(),
      POLL_INTERVAL_MS,
    );
    const timeoutId = setTimeout(() => setAwaiting(false), POLL_TIMEOUT_MS);
    return () => {
      clearInterval(intervalId);
      clearTimeout(timeoutId);
    };
  }, [awaiting]);

  return { awaitingEndpointRollout: awaiting, beginAwaitingEndpointRollout };
};
