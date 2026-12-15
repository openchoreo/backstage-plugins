import { Entity, stringifyEntityRef } from '@backstage/catalog-model';
import { useApi } from '@backstage/core-plugin-api';
import {
  useOpenChoreoQuery,
  useReleaseLine,
} from '@openchoreo/backstage-plugin-react';
import type { ReleaseBindingCondition } from '@openchoreo/backstage-plugin-common';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';
import { isForbiddenError } from '../../../utils/errorUtils';

/** Security an Endpoint's type declares for one of its URLs. */
export interface EndpointURLSecurity {
  scheme: 'none' | 'apiKey' | 'oauth2' | 'basicAuth';
  apiKey?: { in: 'header' | 'query'; name: string };
}

export interface EndpointURLDetails {
  host: string;
  path?: string;
  port: number;
  scheme: string;
  /** Present for URLs that come from an Endpoint's status.urls. */
  security?: EndpointURLSecurity;
}

export interface EndpointInfo {
  name: string;
  type?: string;
  externalURLs?: Record<string, EndpointURLDetails>;
  internalURLs?: Record<string, EndpointURLDetails>;
  /** Namespace-visibility URLs; only an Endpoint resolves them. */
  namespaceURLs?: Record<string, EndpointURLDetails>;
  serviceURL?: EndpointURLDetails;
  /** The project-visibility URL an Endpoint resolved; preferred over serviceURL. */
  projectURL?: EndpointURLDetails;
  /**
   * The component's Endpoint the URLs come from. Unset when they come from
   * the component's ReleaseBinding.
   */
  endpointName?: string;
}

export interface Environment {
  uid?: string;
  name: string;
  resourceName?: string;
  bindingName?: string;
  /**
   * Whether the owning project is deployed in this environment (its cell
   * namespace exists), which a component requires before it can run here.
   * `ready` — deployed; `pending` — project binding exists but its namespace
   * isn't ready yet; `not-deployed` — no project binding for this env.
   * Absent → treat as deployed (backend fail-open).
   */
  projectDeploymentStatus?: 'ready' | 'pending' | 'not-deployed';
  hasComponentTypeOverrides?: boolean;
  dataPlaneRef?: string;
  dataPlaneKind?: 'DataPlane' | 'ClusterDataPlane';
  deployment: {
    status?: 'Ready' | 'NotReady' | 'Failed';
    statusReason?: string;
    statusMessage?: string;
    /** Raw Ready/other conditions from the ReleaseBinding, surfaced so the
     *  detail panel can show the controller's failure reason + message. */
    conditions?: ReleaseBindingCondition[];
    lastDeployed?: string;
    image?: string;
    releaseName?: string;
  };
  endpoints: EndpointInfo[];
  /**
   * The release each of the component line's own Endpoints is bound to in
   * this environment, by Endpoint name. Absent when the component has none.
   */
  endpointReleases?: Record<string, string>;
  /**
   * The component line's own Endpoints marked deleted with their workload
   * endpoint: they only leave environments, so a promotion removes them
   * from the target rather than carrying them along. The same in every
   * environment; absent when there are none.
   */
  deletedEndpoints?: string[];
  /**
   * Set when the component's Endpoints or their bindings couldn't be read
   * (other than for lack of permission): `endpointReleases` is then unknown
   * rather than empty, so the environment isn't taken as caught up.
   */
  endpointReleasesUnknown?: boolean;
  promotionTargets?: {
    name: string;
    resourceName?: string;
  }[];
}

export function useEnvironmentData(entity: Entity) {
  const client = useApi(openChoreoClientApiRef);
  const { releaseLine } = useReleaseLine();

  const { data, loading, isRefetching, error, refetch } = useOpenChoreoQuery(
    ['environments', stringifyEntityRef(entity), releaseLine ?? ''],
    () =>
      client.fetchEnvironmentInfo(entity, releaseLine) as Promise<
        Environment[]
      >,
  );

  return {
    environments: data ?? [],
    loading,
    // Background refresh with environments already on screen — lets the Deploy
    // tab keep content and show a subtle overlay instead of blanking.
    isRefetching,
    error,
    isForbidden: isForbiddenError(error),
    refetch,
  };
}
