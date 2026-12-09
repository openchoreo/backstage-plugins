import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useApi } from '@backstage/core-plugin-api';
import type { Entity } from '@backstage/catalog-model';
import type {
  EndpointTrafficEnvironment,
  EndpointTrafficInfo,
} from '@openchoreo/backstage-plugin-common';
import { effectiveBackends } from '@openchoreo/backstage-plugin-common';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';

export interface EndpointTrafficState {
  info: EndpointTrafficInfo | null;
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

const keyOf = (e: Entity) => `${e.metadata.namespace}/${e.metadata.name}`;

/** Reads an Endpoint's traffic: its backends and environments. */
export function useEndpointTraffic(entity: Entity): EndpointTrafficState {
  const client = useApi(openChoreoClientApiRef);
  const [loaded, setLoaded] = useState<{
    key: string;
    info: EndpointTrafficInfo;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  // Only the latest read of the current Endpoint updates the state, so a
  // slow earlier one, or one for an Endpoint shown before, can't overwrite
  // a newer answer. A refreshed entity with the same name is the same
  // Endpoint.
  const latest = useRef(0);
  const currentKey = useRef(keyOf(entity));
  currentKey.current = keyOf(entity);
  const refetch = useCallback(async () => {
    const key = keyOf(entity);
    if (key !== currentKey.current) return;
    const read = ++latest.current;
    setLoading(true);
    try {
      const next = await client.fetchEndpointTraffic(entity);
      if (read !== latest.current) return;
      setLoaded({ key, info: next });
      setError(null);
    } catch (e) {
      if (read === latest.current) setError(e as Error);
    } finally {
      if (read === latest.current) setLoading(false);
    }
  }, [client, entity]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  // Traffic read for another Endpoint is never shown for this one.
  const info = loaded?.key === keyOf(entity) ? loaded.info : null;
  return { info, loading, error, refetch };
}

const EndpointTrafficContext = createContext<EndpointTrafficState>({
  info: null,
  loading: false,
  error: null,
  refetch: async () => undefined,
});

export const EndpointTrafficProvider = EndpointTrafficContext.Provider;

/** The Endpoint's traffic, as the Deploy tab read it. */
export const useEndpointTrafficContext = () =>
  useContext(EndpointTrafficContext);

/** What an environment serves: the release's backends with its own split. */
export const servedBackends = (env: EndpointTrafficEnvironment) =>
  effectiveBackends(env.release, env.overrides);
