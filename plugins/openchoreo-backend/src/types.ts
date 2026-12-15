import { Organization, Project } from '@openchoreo/cell-diagram';
import type { ObservabilityComponents } from '@openchoreo/openchoreo-client-node';
import type {
  WorkloadResource,
  ReleaseBindingCondition,
  ResolvedEndpointBackend,
} from '@openchoreo/backstage-plugin-common';
import type { ModelsSecretReferences } from './services/SecretReferencesService/SecretReferencesService';
import type {
  SecretResponse,
  SecretsListResponse,
  SecretDetail,
  CreateSecretRequest,
  UpdateSecretRequest,
} from './services/SecretsService/SecretsService';

// Log types from the unified /api/v1/logs/query endpoint
export type LogEntry = ObservabilityComponents['schemas']['ComponentLogEntry'];
export type RuntimeLogsResponse = {
  logs: ObservabilityComponents['schemas']['ComponentLogEntry'][];
  total?: number;
  tookMs?: number;
};

export interface EnvironmentService {
  fetchDeploymentInfo(request: {
    projectName: string;
    componentName: string;
    namespaceName: string;
    releaseLine?: string;
  }): Promise<Environment[]>;

  updateComponentBinding(request: {
    componentName: string;
    projectName: string;
    namespaceName: string;
    releaseLine?: string;
    bindingName: string;
    releaseState: 'Active' | 'Suspend' | 'Undeploy';
  }): Promise<Environment[]>;

  fetchResourceEnvironmentInfo(request: {
    resourceName: string;
    projectName: string;
    namespaceName: string;
    releaseLine?: string;
  }): Promise<ResourceEnvironment[]>;

  updateResourceReleaseBinding(request: {
    resourceName: string;
    projectName: string;
    namespaceName: string;
    releaseLine?: string;
    environment: string;
    releaseName: string;
    retainPolicy?: 'Delete' | 'Retain';
    resourceTypeEnvironmentConfigs?: any;
  }): Promise<unknown>;

  deleteResourceReleaseBinding(request: {
    resourceName: string;
    projectName: string;
    namespaceName: string;
    releaseLine?: string;
    environment: string;
  }): Promise<unknown>;

  fetchProjectEnvironmentInfo(request: {
    projectName: string;
    namespaceName: string;
    releaseLine?: string;
  }): Promise<ProjectEnvironment[]>;

  updateProjectReleaseBinding(request: {
    projectName: string;
    namespaceName: string;
    releaseLine?: string;
    environment: string;
    releaseName: string;
    environmentConfigs?: any;
  }): Promise<unknown>;
}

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

/** An Endpoint's resolved URLs in one environment, per visibility. */
export interface EndpointInvokeURLs {
  project?: EndpointURLDetails;
  namespace?: EndpointURLDetails;
  internal?: EndpointURLDetails;
  external?: EndpointURLDetails;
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
   * Derived from the project's ProjectReleaseBinding `NamespaceReady`
   * condition. `ready` — namespace exists; `pending` — binding exists but the
   * namespace isn't ready yet; `not-deployed` — no project binding for this
   * env. Absent when the project-deployment check could not run (treated as
   * deployed by the UI, fail-open).
   */
  projectDeploymentStatus?: 'ready' | 'pending' | 'not-deployed';
  hasComponentTypeOverrides?: boolean;
  dataPlaneRef?: string;
  dataPlaneKind?: 'DataPlane' | 'ClusterDataPlane';
  deployment: {
    status?: 'Ready' | 'NotReady' | 'Failed' | undefined;
    statusReason?: string;
    statusMessage?: string;
    /** Raw Ready/other conditions from the ReleaseBinding, for surfacing the
     *  controller's failure reason + message in the deploy UI. */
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

export interface ResourceBindingOutput {
  name: string;
  value?: string;
  secretKeyRef?: { name: string; key: string };
  configMapKeyRef?: { name: string; key: string };
}

/**
 * Per-environment view of a Resource's runtime state. One entry per
 * environment in the project's deployment pipeline, including
 * environments where no ResourceReleaseBinding exists yet (so the UI
 * can render a Deploy affordance against them).
 */
export interface ResourceEnvironment {
  uid?: string;
  name: string;
  resourceName?: string;
  dataPlaneRef?: string;
  dataPlaneKind?: 'DataPlane' | 'ClusterDataPlane';
  bindingName?: string;
  resourceRelease?: string;
  retainPolicy?: 'Delete' | 'Retain';
  status?: 'Ready' | 'NotReady' | 'Failed';
  statusReason?: string;
  statusMessage?: string;
  lastDeployed?: string;
  outputs?: ResourceBindingOutput[];
  promotionTargets?: {
    name: string;
    resourceName?: string;
  }[];
  /** Latest ResourceRelease cut by the Resource controller, if any. */
  latestRelease?: string;
}

/**
 * Per-environment view of an Endpoint's deploy state. One entry per
 * environment in the project's deployment pipeline, including environments
 * where no EndpointReleaseBinding exists yet (so the UI can render a Deploy
 * affordance against them).
 */
export interface EndpointEnvironment {
  uid?: string;
  name: string;
  resourceName?: string;
  dataPlaneRef?: string;
  dataPlaneKind?: 'DataPlane' | 'ClusterDataPlane';
  bindingName?: string;
  /** The EndpointRelease pinned to this environment (binding.spec.endpointRelease). */
  endpointRelease?: string;
  /** Per-environment values for the type's environmentConfigs schema. */
  endpointTypeEnvironmentConfigs?: Record<string, unknown>;
  status?: 'Ready' | 'NotReady' | 'Failed';
  statusReason?: string;
  statusMessage?: string;
  lastDeployed?: string;
  /** How each backend resolved in this environment. */
  backends?: ResolvedEndpointBackend[];
  /** The URLs the Endpoint is invoked at here, per visibility. */
  urls?: EndpointInvokeURLs;
  promotionTargets?: {
    name: string;
    resourceName?: string;
  }[];
  /** Latest EndpointRelease cut by the Endpoint controller, if any. */
  latestRelease?: string;
}

/**
 * Per-environment view of a Project's deploy state. One entry per environment
 * in the project's deployment pipeline, including environments where no
 * ProjectReleaseBinding exists yet (so the UI can render a Deploy affordance
 * against them).
 */
export interface ProjectEnvironment {
  uid?: string;
  name: string;
  resourceName?: string;
  dataPlaneRef?: string;
  dataPlaneKind?: 'DataPlane' | 'ClusterDataPlane';
  bindingName?: string;
  /** The ProjectRelease pinned to this environment (binding.spec.projectRelease). */
  projectRelease?: string;
  status?: 'Ready' | 'NotReady' | 'Failed';
  statusReason?: string;
  statusMessage?: string;
  lastDeployed?: string;
  /** The data-plane namespace owned by this binding (binding.status.namespace). */
  namespace?: string;
  promotionTargets?: {
    name: string;
    resourceName?: string;
  }[];
  /** Latest ProjectRelease cut by the Project controller, if any. */
  latestRelease?: string;
}

export type ObjectToFetch = {
  group: string;
  apiVersion: string;
  plural: string;
  objectType: 'customresources';
};

export const environmentChoreoWorkflowTypes: ObjectToFetch[] = [
  {
    group: 'core.choreo.dev',
    apiVersion: 'v1',
    plural: 'environments',
    objectType: 'customresources',
  },
  {
    group: 'core.choreo.dev',
    apiVersion: 'v1',
    plural: 'deployments',
    objectType: 'customresources',
  },
  {
    group: 'core.choreo.dev',
    apiVersion: 'v1',
    plural: 'endpoints',
    objectType: 'customresources',
  },
];

export const cellChoreoWorkflowTypes: ObjectToFetch[] = [
  {
    group: 'core.choreo.dev',
    apiVersion: 'v1',
    plural: 'projects',
    objectType: 'customresources',
  },
  {
    group: 'core.choreo.dev',
    apiVersion: 'v1',
    plural: 'components',
    objectType: 'customresources',
  },
  {
    group: 'core.choreo.dev',
    apiVersion: 'v1',
    plural: 'endpoints',
    objectType: 'customresources',
  },
];

export interface CellDiagramService {
  fetchProjectInfo(
    request: {
      projectName: string;
      namespaceName: string;
      environmentName?: string;
      startTime?: string;
      endTime?: string;
    },
    token?: string,
  ): Promise<Project | undefined>;

  fetchNamespaceInfo(
    request: {
      namespaceName: string;
    },
    token?: string,
  ): Promise<Organization | undefined>;
}

export interface WorkloadService {
  fetchWorkloadInfo(
    request: {
      projectName: string;
      componentName: string;
      namespaceName: string;
      releaseLine?: string;
    },
    token?: string,
  ): Promise<WorkloadResource | null>;

  applyWorkload(
    request: {
      projectName: string;
      componentName: string;
      namespaceName: string;
      releaseLine?: string;
      workload: WorkloadResource;
      isNew: boolean;
    },
    token?: string,
  ): Promise<WorkloadResource>;
}

export interface RuntimeLogsService {
  fetchRuntimeLogs(
    request: {
      componentName: string;
      environmentName: string;
      logLevels?: ('DEBUG' | 'INFO' | 'WARN' | 'ERROR')[];
      startTime?: string;
      endTime?: string;
      limit?: number;
      offset?: number;
    },
    namespaceName: string,
    projectName: string,
    token?: string,
  ): Promise<RuntimeLogsResponse>;
}

export interface SecretReferencesService {
  fetchSecretReferences(
    namespaceName: string,
    token?: string,
  ): Promise<ModelsSecretReferences>;
}

export interface SecretsService {
  listSecrets(
    namespaceName: string,
    token?: string,
  ): Promise<SecretsListResponse>;
  getSecret(
    namespaceName: string,
    secretName: string,
    token?: string,
  ): Promise<SecretDetail>;
  createSecret(
    namespaceName: string,
    body: CreateSecretRequest,
    userToken?: string,
  ): Promise<SecretResponse>;
  updateSecret(
    namespaceName: string,
    secretName: string,
    body: UpdateSecretRequest,
    userToken?: string,
  ): Promise<SecretResponse>;
  deleteSecret(
    namespaceName: string,
    secretName: string,
    userToken?: string,
  ): Promise<void>;
}

// LogEntry and RuntimeLogsResponse are now imported from the generated observability client
// See @openchoreo/openchoreo-client-node/src/generated/observability/types
