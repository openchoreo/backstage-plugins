import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * After a UI save that changes the component's own Endpoints, the
 * controller cuts a new EndpointRelease and auto-deploys it to the first
 * environment a few seconds later. The component's binding doesn't change,
 * so the deploy view's NotReady polling never starts, and the refetch on
 * return lands before the new Endpoint release is bound: the first
 * environment would keep showing "Promoted" until the page is reloaded.
 *
 * This hook polls the environment list for a bounded window, until the
 * Endpoint releases bound in the first environment move away from what they
 * were at save time.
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
  /** Re-read the environment list, which carries `endpointReleases`. */
  refetchEnvironments: () => void;
}

interface UseAwaitEndpointRolloutResult {
  /** True while polling after a save that changed Endpoints. */
  awaitingEndpointRollout: boolean;
  /**
   * Call right after a save that changed the component's Endpoints.
   * Captures the first environment's Endpoint releases as the baseline.
   */
  beginAwaitingEndpointRollout: () => void;
}

const keyOf = (releases: Record<string, string> | undefined) =>
  JSON.stringify(
    Object.entries(releases ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  );

export const useAwaitEndpointRollout = ({
  endpointReleases,
  refetchEnvironments,
}: UseAwaitEndpointRolloutArgs): UseAwaitEndpointRolloutResult => {
  const [awaiting, setAwaiting] = useState(false);
  // Baseline in a ref: only `awaiting` should (re)start the polling effect.
  const baselineRef = useRef<string>(keyOf(undefined));
  const current = keyOf(endpointReleases);
  // The latest refetch in a ref too: callers may pass a new function on
  // every render (the query's refetch wrapper is), and each poll re-renders
  // them. Restarting the effect then would restart the 30s deadline on
  // every poll, so it would never be reached.
  const refetchRef = useRef(refetchEnvironments);
  refetchRef.current = refetchEnvironments;

  const beginAwaitingEndpointRollout = useCallback(() => {
    baselineRef.current = current;
    setAwaiting(true);
  }, [current]);

  // Stop as soon as the first environment's Endpoint releases change.
  useEffect(() => {
    if (awaiting && current !== baselineRef.current) setAwaiting(false);
  }, [awaiting, current]);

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
