import { DiscoveryApi, FetchApi } from '@backstage/core-plugin-api';
import { ResponseError } from '@backstage/errors';
import { Entity, stringifyEntityRef } from '@backstage/catalog-model';
import {
  CHOREO_ANNOTATIONS,
  isSameReleaseLine,
  toStoredReleaseLine,
  type WorkloadResource,
  type ReleaseBindingCondition,
  type ReleaseBindingRevision,
  type ProjectReleaseBindingRevision,
  type ResourceReleaseBindingRevision,
  type RollbackResponse,
  type DeleteBindingRevisionResponse,
  type BindingRevisionHistoryLimit,
  type ReleaseLineSummary,
  type ReleaseLineOverrides,
  type ReleaseLineResource,
  type AllowedEndpointTypeEntry,
  type ComponentEndpointInput,
  type ComponentEndpointSummary,
  type EndpointTypeKind,
} from '@openchoreo/backstage-plugin-common';
import { CLUSTER_SCOPED_RESOURCE_KINDS } from './OpenChoreoClientApi';
import type {
  OpenChoreoClientApi,
  ActionInfo,
  ComponentReleaseResponse,
  ComponentReleasesResponse,
  CreateReleaseResponse,
  SchemaResponse,
  ReleaseBindingsResponse,
  ResourceReleaseResponse,
  ResourceReleaseBindingsResponse,
  ProjectReleaseBindingsResponse,
  ProjectEnvironment,
  WorkflowSchemaResponse,
  ComponentInfo,
  SecretReferencesResponse,
  ComponentTrait,
  UserTypeConfig,
  NamespaceSummary,
  PlatformVersion,
  ProjectSummary,
  ComponentSummary,
  Secret,
  SecretsListResponse,
  CreateSecretRequest,
  UpdateSecretRequest,
  PlatformResourceKind,
  ResourceCRUDResponse,
  ClusterRole,
  NamespaceRole,
  ClusterRoleBinding,
  ClusterRoleBindingRequest,
  NamespaceRoleBinding,
  NamespaceRoleBindingRequest,
  ClusterRoleBindingFilters,
  NamespaceRoleBindingFilters,
  RoleBindingsLookup,
  ResourceEventsResponse,
  PodLogsResponse,
  ResourceEnvironment,
  EndpointEnvironment,
  EndpointReleaseResponse,
  ResourceTypeOutput,
} from './OpenChoreoClientApi';
import type { Environment } from '../components/RuntimeLogs/types';
import type { BindingKind } from '../components/Environments/utils/revisionUtils';

// ============================================
// API Endpoints
// ============================================

const API_ENDPOINTS = {
  ENVIRONMENT_INFO: '/deploy',
  DELETE_RELEASE_BINDING: '/delete-release-binding',
  CELL_DIAGRAM: '/cell-diagram',
  NAMESPACE_CELL_DIAGRAM: '/namespace-cell-diagram',
  DEPLOYEMNT_WORKLOAD: '/workload',
  UPDATE_BINDING: '/update-binding',
  ROLLOUT_RESTART_BINDING: '/rollout-restart-binding',
  DASHBOARD_BINDINGS_COUNT: '/dashboard/bindings-count',
  CREATE_RELEASE: '/create-release',
  DEPLOY_RELEASE: '/deploy-release',
  COMPONENT_RELEASE: '/component-release',
  COMPONENT_RELEASE_SCHEMA: '/component-release-schema',
  RELEASE_BINDINGS: '/release-bindings',
  RELEASE_LINES: '/release-lines',
  RESOURCE_RELEASE: '/resource-release',
  RESOURCE_RELEASE_BINDINGS: '/resource-release-bindings',
  RESOURCE_ENVIRONMENT_INFO: '/resource-environment-info',
  UPDATE_RESOURCE_RELEASE_BINDING: '/update-resource-release-binding',
  DELETE_RESOURCE_RELEASE_BINDING: '/delete-resource-release-binding',
  PROJECT_RELEASE_BINDINGS: '/project-release-bindings',
  PROJECT_ENVIRONMENT_INFO: '/project-environment-info',
  UPDATE_PROJECT_RELEASE_BINDING: '/update-project-release-binding',
  PROJECT_RELEASE_SCHEMA: '/project-release-schema',
  COMPONENT_RELEASES: '/component-releases',
  RELEASE_BINDING_REVISIONS: '/release-binding-revisions',
  ROLLBACK_RELEASE_BINDING: '/rollback-release-binding',
  DELETE_RELEASE_BINDING_REVISION: '/delete-release-binding-revision',
  RESOURCE_RELEASE_BINDING_REVISIONS: '/resource-release-binding-revisions',
  ROLLBACK_RESOURCE_RELEASE_BINDING: '/rollback-resource-release-binding',
  PROJECT_RELEASE_BINDING_REVISIONS: '/project-release-binding-revisions',
  ROLLBACK_PROJECT_RELEASE_BINDING: '/rollback-project-release-binding',
  DELETE_PROJECT_RELEASE_BINDING_REVISION:
    '/delete-project-release-binding-revision',
  DELETE_RESOURCE_RELEASE_BINDING_REVISION:
    '/delete-resource-release-binding-revision',
  BINDING_REVISION_HISTORY_LIMIT: '/binding-revision-history-limit',
  UPDATE_RELEASE_BINDING: '/update-release-binding',
  PATCH_RELEASE_BINDING: '/patch-release-binding',
  RESOURCE_TREE: '/resourcetree',
  RESOURCE_EVENTS: '/resource-events',
  ENDPOINT_RESOURCE_TREE: '/endpoint-resourcetree',
  ENDPOINT_RESOURCE_EVENTS: '/endpoint-resource-events',
  POD_LOGS: '/pod-logs',
  WORKFLOW_SCHEMA: '/workflow-schema',
  COMPONENT_WORKFLOW_PARAMETERS: '/workflow-parameters',
  SECRET_REFERENCES: '/secret-references',
  COMPONENT: '/component',
  DEPLOYMENT_PIPELINE: '/deployment-pipeline',
  BUILDS: '/builds',
  COMPONENT_TYPE_SCHEMA: '/component-type-schema',
  CLUSTER_COMPONENT_TYPE_SCHEMA: '/cluster-component-type-schema',
  RESOURCE_TYPE_SCHEMA: '/resource-type-schema',
  CLUSTER_RESOURCE_TYPE_SCHEMA: '/cluster-resource-type-schema',
  RESOURCE_TYPE_OUTPUTS: '/resource-type-outputs',
  CLUSTER_RESOURCE_TYPE_OUTPUTS: '/cluster-resource-type-outputs',
  RESOURCE_RELEASE_SCHEMA: '/resource-release-schema',
  ENDPOINT_ENVIRONMENT_INFO: '/endpoint-environment-info',
  UPDATE_ENDPOINT_RELEASE_BINDING: '/update-endpoint-release-binding',
  DELETE_ENDPOINT_RELEASE_BINDING: '/delete-endpoint-release-binding',
  ENDPOINT_RELEASE: '/endpoint-release',
  ENDPOINT_RELEASE_SCHEMA: '/endpoint-release-schema',
  ENDPOINT_BACKENDS: '/endpoint-backends',
  ENDPOINT_TYPE_SCHEMA: '/endpoint-type-schema',
  CLUSTER_ENDPOINT_TYPE_SCHEMA: '/cluster-endpoint-type-schema',
  COMPONENT_ENDPOINTS: '/component-endpoints',
  RELEASE_LINE_ENDPOINT_DRAFTS: '/release-line-endpoint-drafts',
  COMPONENT_TRAITS: '/component-traits',
  RELEASE_LINE: '/release-line',
  COMPONENT_CONFIG: '/component-config',
  TRAITS: '/traits',
  TRAIT_SCHEMA: '/trait-schema',
  CLUSTER_TRAITS: '/cluster-traits',
  CLUSTER_TRAIT_SCHEMA: '/cluster-trait-schema',
  // Authorization endpoints
  AUTHZ_ACTIONS: '/authz/actions',
  // Configuration endpoints
  USER_TYPES: '/user-types',
  // Secrets endpoints
  SECRETS: '/secrets',
  // Platform endpoints
  PLATFORM_VERSION: '/platform-version',
  // Hierarchy data endpoints
  NAMESPACES: '/namespaces',
  PROJECTS: '/projects', // GET /namespaces/{namespaceName}/projects
  COMPONENTS: '/components', // GET /namespaces/{namespaceName}/projects/{projectName}/components
  ENTITY_ANNOTATIONS: '/entity-annotations',
  // Platform resource definition endpoint
  PLATFORM_RESOURCE_DEFINITION: '/platform-resource/definition',
  // Cluster/Namespace scoped authorization endpoints
  CLUSTER_ROLES: '/clusterroles',
  CLUSTER_ROLE_BINDINGS: '/clusterrolebindings',
} as const;

// ============================================
// Entity Metadata Utilities
// ============================================

interface EntityMetadata {
  component: string;
  project: string;
  namespace: string;
}

function extractEntityMetadata(entity: Entity): EntityMetadata {
  const component = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT];
  const project = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.PROJECT];
  const namespace = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

  if (!component || !project || !namespace) {
    throw new Error(
      'Missing required OpenChoreo annotations in entity. ' +
        `Required: ${CHOREO_ANNOTATIONS.COMPONENT}, ${CHOREO_ANNOTATIONS.PROJECT}, ${CHOREO_ANNOTATIONS.NAMESPACE}`,
    );
  }

  return { component, project, namespace };
}

/** A release line resource with the given overrides, owned by the entity's component. */
function buildReleaseLineResource(
  metadata: EntityMetadata,
  releaseLineName: string,
  overrides: ReleaseLineOverrides,
): ReleaseLineResource {
  return {
    apiVersion: 'openriti.dev/v1alpha1',
    kind: 'ReleaseLine',
    metadata: { name: releaseLineName, namespace: metadata.namespace },
    spec: {
      owner: {
        projectName: metadata.project,
        componentName: metadata.component,
      },
      ...overrides,
    },
  };
}

function tryExtractEntityMetadata(entity: Entity): EntityMetadata | null {
  const component = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT];
  const project = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.PROJECT];
  const namespace = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

  if (!component || !project || !namespace) {
    return null;
  }

  return { component, project, namespace };
}

function entityMetadataToParams(
  metadata: EntityMetadata,
): Record<string, string> {
  return {
    componentName: metadata.component,
    projectName: metadata.project,
    namespaceName: metadata.namespace,
  };
}

/**
 * Adds the `releaseLine` query parameter for a release line. The main line is
 * left out, so `main` is never sent to be written into a resource.
 */
function withReleaseLine(
  params: Record<string, string>,
  releaseLine?: string,
): Record<string, string> {
  const line = toStoredReleaseLine(releaseLine);
  return line ? { ...params, releaseLine: line } : params;
}

/** The component a Component entity stands for, as the BFF's bodies name it. */
function componentRefBody(entity: Entity) {
  const { component, project, namespace } = extractEntityMetadata(entity);
  return {
    componentName: component,
    projectName: project,
    namespaceName: namespace,
  };
}

/** The `releaseLine` body field for a release line, left out for the main line. */
function releaseLineField(releaseLine?: string): { releaseLine?: string } {
  const line = toStoredReleaseLine(releaseLine);
  return line ? { releaseLine: line } : {};
}

interface ResourceEntityMetadata {
  resourceName: string;
  projectName: string;
  namespaceName: string;
}

function extractResourceEntityMetadata(entity: Entity): ResourceEntityMetadata {
  const resourceName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.RESOURCE];
  const projectName = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.PROJECT];
  const namespaceName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

  if (!resourceName || !projectName || !namespaceName) {
    throw new Error(
      'Missing required OpenChoreo annotations on Resource entity. ' +
        `Required: ${CHOREO_ANNOTATIONS.RESOURCE}, ${CHOREO_ANNOTATIONS.PROJECT}, ${CHOREO_ANNOTATIONS.NAMESPACE}`,
    );
  }

  return { resourceName, projectName, namespaceName };
}

interface EndpointEntityMetadata {
  endpointName: string;
  projectName: string;
  namespaceName: string;
}

function extractEndpointEntityMetadata(entity: Entity): EndpointEntityMetadata {
  const endpointName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.ENDPOINT];
  const projectName = entity.metadata.annotations?.[CHOREO_ANNOTATIONS.PROJECT];
  const namespaceName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

  if (!endpointName || !projectName || !namespaceName) {
    throw new Error(
      'Missing required OpenChoreo annotations on Endpoint entity. ' +
        `Required: ${CHOREO_ANNOTATIONS.ENDPOINT}, ${CHOREO_ANNOTATIONS.PROJECT}, ${CHOREO_ANNOTATIONS.NAMESPACE}`,
    );
  }

  return { endpointName, projectName, namespaceName };
}

interface ProjectEntityMetadata {
  projectName: string;
  namespaceName: string;
}

function extractProjectEntityMetadata(entity: Entity): ProjectEntityMetadata {
  // A Project entity (catalog kind System) carries its project name as the
  // entity name; the OpenRiti namespace is annotated.
  const projectName = entity.metadata.name;
  const namespaceName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

  if (!projectName || !namespaceName) {
    throw new Error(
      'Missing required OpenChoreo annotations on Project entity. ' +
        `Required: project name and ${CHOREO_ANNOTATIONS.NAMESPACE}`,
    );
  }

  return { projectName, namespaceName };
}

// ============================================
// OpenRiti Client Implementation
// ============================================

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';

/**
 * OpenRiti Client - implements all OpenRiti backend operations.
 *
 * This class encapsulates all API calls to the OpenRiti backend,
 * handling authentication, URL construction, and error handling.
 */
export class OpenChoreoClient implements OpenChoreoClientApi {
  constructor(
    private readonly discovery: DiscoveryApi,
    private readonly fetchApi: FetchApi,
  ) {}

  // ============================================
  // Private Helpers
  // ============================================

  private async apiFetch<T = unknown>(
    endpoint: string,
    options?: {
      method?: HttpMethod;
      body?: unknown;
      params?: Record<string, string>;
    },
  ): Promise<T> {
    const baseUrl = await this.discovery.getBaseUrl('openchoreo');
    const url = new URL(`${baseUrl}${endpoint}`);

    if (options?.params) {
      url.search = new URLSearchParams(options.params).toString();
    }

    const headers: HeadersInit = {};

    if (options?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await this.fetchApi.fetch(url.toString(), {
      method: options?.method || 'GET',
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body:
        options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (!response.ok) {
      throw await ResponseError.fromResponse(response);
    }

    // Handle 204 No Content responses (e.g., successful deletes)
    if (response.status === 204) {
      return undefined as T;
    }

    return response.json();
  }

  // ============================================
  // Environment Operations
  // ============================================

  async fetchEnvironmentInfo(
    entity: Entity,
    releaseLine?: string,
  ): Promise<any> {
    const metadata = tryExtractEntityMetadata(entity);
    if (!metadata) {
      return [];
    }

    return this.apiFetch(API_ENDPOINTS.ENVIRONMENT_INFO, {
      params: withReleaseLine(entityMetadataToParams(metadata), releaseLine),
    });
  }

  async deleteReleaseBinding(
    entity: Entity,
    environment: string,
    releaseLine?: string,
  ): Promise<any> {
    const { component, project, namespace } = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.DELETE_RELEASE_BINDING, {
      method: 'DELETE',
      body: {
        namespaceName: namespace,
        projectName: project,
        componentName: component,
        environment,
        ...releaseLineField(releaseLine),
      },
    });
  }

  async updateComponentBinding(
    entity: Entity,
    bindingName: string,
    releaseState: 'Active' | 'Suspend' | 'Undeploy',
    releaseLine?: string,
  ): Promise<any> {
    const { component, project, namespace } = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.UPDATE_BINDING, {
      method: 'PATCH',
      body: {
        namespaceName: namespace,
        projectName: project,
        componentName: component,
        bindingName,
        releaseState,
        ...releaseLineField(releaseLine),
      },
    });
  }

  async rolloutRestartReleaseBinding(
    entity: Entity,
    bindingName: string,
    releaseLine?: string,
  ): Promise<any> {
    const { component, project, namespace } = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.ROLLOUT_RESTART_BINDING, {
      method: 'POST',
      body: {
        namespaceName: namespace,
        projectName: project,
        componentName: component,
        bindingName,
        ...releaseLineField(releaseLine),
      },
    });
  }

  async patchComponent(entity: Entity, autoDeploy: boolean): Promise<any> {
    const { component, project, namespace } = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.COMPONENT, {
      method: 'PATCH',
      body: {
        namespaceName: namespace,
        projectName: project,
        componentName: component,
        autoDeploy,
      },
    });
  }

  async createComponentRelease(
    entity: Entity,
    releaseName?: string,
    releaseLine?: string,
  ): Promise<CreateReleaseResponse> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<CreateReleaseResponse>(API_ENDPOINTS.CREATE_RELEASE, {
      method: 'POST',
      params: entityMetadataToParams(metadata),
      body: { releaseName, ...releaseLineField(releaseLine) },
    });
  }

  async deployRelease(entity: Entity, releaseName: string): Promise<any> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.DEPLOY_RELEASE, {
      method: 'POST',
      params: entityMetadataToParams(metadata),
      body: { releaseName },
    });
  }

  async fetchComponentRelease(
    entity: Entity,
    releaseName: string,
  ): Promise<ComponentReleaseResponse> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<ComponentReleaseResponse>(
      API_ENDPOINTS.COMPONENT_RELEASE,
      {
        params: {
          namespaceName: metadata.namespace,
          releaseName,
        },
      },
    );
  }

  async fetchComponentReleaseSchema(
    entity: Entity,
    releaseName: string,
  ): Promise<SchemaResponse> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.COMPONENT_RELEASE_SCHEMA, {
      params: {
        ...entityMetadataToParams(metadata),
        releaseName,
      },
    });
  }

  async fetchReleaseLines(entity: Entity): Promise<ReleaseLineSummary[]> {
    const metadata = extractEntityMetadata(entity);

    const response = await this.apiFetch<{
      data?: { items?: ReleaseLineSummary[] };
    }>(API_ENDPOINTS.RELEASE_LINES, {
      params: {
        componentName: metadata.component,
        namespaceName: metadata.namespace,
      },
    });
    return response.data?.items ?? [];
  }

  async fetchReleaseBindings(
    entity: Entity,
    releaseLine?: string,
    options?: { allReleaseLines?: boolean },
  ): Promise<ReleaseBindingsResponse> {
    const metadata = extractEntityMetadata(entity);
    const params = options?.allReleaseLines
      ? { ...entityMetadataToParams(metadata), allReleaseLines: 'true' }
      : withReleaseLine(entityMetadataToParams(metadata), releaseLine);

    return this.apiFetch<ReleaseBindingsResponse>(
      API_ENDPOINTS.RELEASE_BINDINGS,
      { params },
    );
  }

  async fetchResourceRelease(
    entity: Entity,
    releaseName: string,
  ): Promise<ResourceReleaseResponse> {
    const { namespaceName } = extractResourceEntityMetadata(entity);

    return this.apiFetch<ResourceReleaseResponse>(
      API_ENDPOINTS.RESOURCE_RELEASE,
      {
        params: {
          namespaceName,
          releaseName,
        },
      },
    );
  }

  async fetchResourceReleaseBindings(
    entity: Entity,
  ): Promise<ResourceReleaseBindingsResponse> {
    const { resourceName, projectName, namespaceName } =
      extractResourceEntityMetadata(entity);

    return this.apiFetch<ResourceReleaseBindingsResponse>(
      API_ENDPOINTS.RESOURCE_RELEASE_BINDINGS,
      {
        params: { resourceName, projectName, namespaceName },
      },
    );
  }

  async fetchResourceEnvironmentInfo(
    entity: Entity,
  ): Promise<ResourceEnvironment[]> {
    const { resourceName, projectName, namespaceName } =
      extractResourceEntityMetadata(entity);

    return this.apiFetch<ResourceEnvironment[]>(
      API_ENDPOINTS.RESOURCE_ENVIRONMENT_INFO,
      {
        params: { resourceName, projectName, namespaceName },
      },
    );
  }

  async updateResourceReleaseBinding(
    entity: Entity,
    environment: string,
    options: {
      resourceRelease: string;
      retainPolicy?: 'Delete' | 'Retain';
      resourceTypeEnvironmentConfigs?: unknown;
    },
  ): Promise<unknown> {
    const { resourceName, projectName, namespaceName } =
      extractResourceEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.UPDATE_RESOURCE_RELEASE_BINDING, {
      method: 'PUT',
      body: {
        resourceName,
        projectName,
        namespaceName,
        environment,
        releaseName: options.resourceRelease,
        ...(options.retainPolicy !== undefined
          ? { retainPolicy: options.retainPolicy }
          : {}),
        ...(options.resourceTypeEnvironmentConfigs !== undefined
          ? {
              resourceTypeEnvironmentConfigs:
                options.resourceTypeEnvironmentConfigs,
            }
          : {}),
      },
    });
  }

  async deleteResourceReleaseBinding(
    entity: Entity,
    environment: string,
  ): Promise<unknown> {
    const { resourceName, projectName, namespaceName } =
      extractResourceEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.DELETE_RESOURCE_RELEASE_BINDING, {
      method: 'DELETE',
      body: {
        resourceName,
        projectName,
        namespaceName,
        environment,
      },
    });
  }

  async fetchEndpointEnvironmentInfo(
    entity: Entity,
  ): Promise<EndpointEnvironment[]> {
    return this.apiFetch<EndpointEnvironment[]>(
      API_ENDPOINTS.ENDPOINT_ENVIRONMENT_INFO,
      { params: { ...extractEndpointEntityMetadata(entity) } },
    );
  }

  async updateEndpointReleaseBinding(
    entity: Entity,
    environment: string,
    options: {
      endpointRelease?: string;
      endpointTypeEnvironmentConfigs?: Record<string, unknown>;
    },
  ): Promise<unknown> {
    return this.apiFetch(API_ENDPOINTS.UPDATE_ENDPOINT_RELEASE_BINDING, {
      method: 'PUT',
      body: {
        ...extractEndpointEntityMetadata(entity),
        environment,
        ...(options.endpointRelease !== undefined
          ? { releaseName: options.endpointRelease }
          : {}),
        ...(options.endpointTypeEnvironmentConfigs !== undefined
          ? {
              endpointTypeEnvironmentConfigs:
                options.endpointTypeEnvironmentConfigs,
            }
          : {}),
      },
    });
  }

  async deleteEndpointReleaseBinding(
    entity: Entity,
    environment: string,
  ): Promise<unknown> {
    return this.apiFetch(API_ENDPOINTS.DELETE_ENDPOINT_RELEASE_BINDING, {
      method: 'DELETE',
      body: { ...extractEndpointEntityMetadata(entity), environment },
    });
  }

  async fetchEndpointRelease(
    entity: Entity,
    releaseName: string,
  ): Promise<EndpointReleaseResponse> {
    const { namespaceName } = extractEndpointEntityMetadata(entity);
    return this.apiFetch<EndpointReleaseResponse>(
      API_ENDPOINTS.ENDPOINT_RELEASE,
      { params: { namespaceName, releaseName } },
    );
  }

  async fetchEndpointReleaseSchema(
    namespaceName: string,
    releaseName: string,
  ): Promise<{ success: boolean; data?: Record<string, unknown> }> {
    return this.apiFetch(API_ENDPOINTS.ENDPOINT_RELEASE_SCHEMA, {
      params: { namespaceName, releaseName },
    });
  }

  async addEndpointBackend(
    entity: Entity,
    backend: {
      component: string;
      workloadEndpoint: string;
      releaseLine?: string;
      weight?: number;
    },
  ): Promise<{ name: string; backendName: string }> {
    const { namespaceName, endpointName } =
      extractEndpointEntityMetadata(entity);
    return this.apiFetch(API_ENDPOINTS.ENDPOINT_BACKENDS, {
      method: 'POST',
      body: { namespaceName, endpointName, ...backend },
    });
  }

  async updateEndpointBackendWeight(
    entity: Entity,
    backendName: string,
    weight: number,
  ): Promise<void> {
    const { namespaceName, endpointName } =
      extractEndpointEntityMetadata(entity);
    await this.apiFetch(API_ENDPOINTS.ENDPOINT_BACKENDS, {
      method: 'PATCH',
      body: { namespaceName, endpointName, backendName, weight },
    });
  }

  async removeEndpointBackend(
    entity: Entity,
    backendName: string,
  ): Promise<void> {
    const { namespaceName, endpointName } =
      extractEndpointEntityMetadata(entity);
    await this.apiFetch(API_ENDPOINTS.ENDPOINT_BACKENDS, {
      method: 'DELETE',
      body: { namespaceName, endpointName, backendName },
    });
  }

  async fetchEndpointTypeParametersSchema(
    kind: 'EndpointType' | 'ClusterEndpointType',
    name: string,
    namespaceName?: string,
  ): Promise<{ success: boolean; data?: Record<string, unknown> }> {
    if (kind === 'ClusterEndpointType') {
      return this.apiFetch(API_ENDPOINTS.CLUSTER_ENDPOINT_TYPE_SCHEMA, {
        params: { cetName: name },
      });
    }
    if (!namespaceName) {
      throw new Error(`A namespace is required to read EndpointType ${name}`);
    }
    return this.apiFetch(API_ENDPOINTS.ENDPOINT_TYPE_SCHEMA, {
      params: { namespaceName, etName: name },
    });
  }

  async fetchComponentEndpoints(
    entity: Entity,
    releaseLine?: string,
  ): Promise<{
    endpoints: ComponentEndpointSummary[];
    allowedEndpoints: AllowedEndpointTypeEntry[];
    /** Whether the ComponentType stays on legacy endpoints. */
    legacyEndpoints: boolean;
  }> {
    const { component, project, namespace } = extractEntityMetadata(entity);
    const annotations = entity.metadata.annotations ?? {};
    // The annotation reads `<workloadType>/<name>`.
    const componentType = annotations[CHOREO_ANNOTATIONS.COMPONENT_TYPE] ?? '';
    return this.apiFetch(API_ENDPOINTS.COMPONENT_ENDPOINTS, {
      params: withReleaseLine(
        {
          componentName: component,
          projectName: project,
          namespaceName: namespace,
          componentTypeKind:
            annotations[CHOREO_ANNOTATIONS.COMPONENT_TYPE_KIND] ??
            'ComponentType',
          componentTypeName: componentType.slice(
            componentType.indexOf('/') + 1,
          ),
        },
        releaseLine,
      ),
    });
  }

  async fetchReleaseLineEndpointDrafts(
    entity: Entity,
    releaseLine: string,
  ): Promise<ComponentEndpointInput[]> {
    return this.apiFetch(API_ENDPOINTS.RELEASE_LINE_ENDPOINT_DRAFTS, {
      params: withReleaseLine(componentRefBody(entity), releaseLine),
    });
  }

  async createComponentEndpoint(
    entity: Entity,
    endpoint: {
      workloadEndpoint: string;
      typeKind: EndpointTypeKind;
      typeName: string;
      visibility: string[];
      parameters?: Record<string, unknown>;
      autoDeploy: boolean;
    },
    releaseLine?: string,
  ): Promise<{ name: string }> {
    return this.apiFetch(API_ENDPOINTS.COMPONENT_ENDPOINTS, {
      method: 'POST',
      body: {
        ...componentRefBody(entity),
        ...releaseLineField(releaseLine),
        ...endpoint,
      },
    });
  }

  async updateComponentEndpoint(
    entity: Entity,
    endpointName: string,
    update: {
      visibility: string[];
      parameters?: Record<string, unknown>;
      workloadEndpoint?: string;
    },
    releaseLine?: string,
  ): Promise<ComponentEndpointSummary> {
    return this.apiFetch(API_ENDPOINTS.COMPONENT_ENDPOINTS, {
      method: 'PUT',
      body: {
        ...componentRefBody(entity),
        ...releaseLineField(releaseLine),
        endpointName,
        ...update,
      },
    });
  }

  async deleteComponentEndpoint(
    entity: Entity,
    endpointName: string,
    releaseLine?: string,
  ): Promise<void> {
    await this.apiFetch(API_ENDPOINTS.COMPONENT_ENDPOINTS, {
      method: 'DELETE',
      body: {
        ...componentRefBody(entity),
        ...releaseLineField(releaseLine),
        endpointName,
      },
    });
  }
  async fetchProjectEnvironmentInfo(
    entity: Entity,
  ): Promise<ProjectEnvironment[]> {
    const { projectName, namespaceName } = extractProjectEntityMetadata(entity);

    return this.apiFetch<ProjectEnvironment[]>(
      API_ENDPOINTS.PROJECT_ENVIRONMENT_INFO,
      {
        params: { projectName, namespaceName },
      },
    );
  }

  async fetchProjectReleaseBindings(
    entity: Entity,
  ): Promise<ProjectReleaseBindingsResponse> {
    const { projectName, namespaceName } = extractProjectEntityMetadata(entity);

    return this.apiFetch<ProjectReleaseBindingsResponse>(
      API_ENDPOINTS.PROJECT_RELEASE_BINDINGS,
      {
        params: { projectName, namespaceName },
      },
    );
  }

  async updateProjectReleaseBinding(
    entity: Entity,
    environment: string,
    options: {
      projectRelease: string;
      environmentConfigs?: unknown;
    },
  ): Promise<unknown> {
    const { projectName, namespaceName } = extractProjectEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.UPDATE_PROJECT_RELEASE_BINDING, {
      method: 'PUT',
      body: {
        projectName,
        namespaceName,
        environment,
        releaseName: options.projectRelease,
        ...(options.environmentConfigs !== undefined
          ? { environmentConfigs: options.environmentConfigs }
          : {}),
      },
    });
  }

  async fetchProjectReleaseSchema(
    namespaceName: string,
    releaseName: string,
    section: 'parameters' | 'environmentConfigs',
  ): Promise<{ success: boolean; data?: Record<string, unknown> }> {
    return this.apiFetch(API_ENDPOINTS.PROJECT_RELEASE_SCHEMA, {
      params: { namespaceName, releaseName, section },
    });
  }

  async listComponentReleases(
    entity: Entity,
    releaseLine?: string,
  ): Promise<ComponentReleasesResponse> {
    const metadata = extractEntityMetadata(entity);

    const response = await this.apiFetch<ComponentReleasesResponse>(
      API_ENDPOINTS.COMPONENT_RELEASES,
      {
        params: {
          componentName: metadata.component,
          namespaceName: metadata.namespace,
        },
      },
    );
    if (!response.data) {
      return response;
    }
    return {
      ...response,
      data: {
        items: response.data.items.filter(release =>
          isSameReleaseLine(release.spec?.owner?.releaseLine, releaseLine),
        ),
      },
    };
  }

  async listReleaseBindingRevisions(
    entity: Entity,
    environment: string,
    bindingName?: string,
  ): Promise<ReleaseBindingRevision[]> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<ReleaseBindingRevision[]>(
      API_ENDPOINTS.RELEASE_BINDING_REVISIONS,
      {
        params: {
          namespaceName: metadata.namespace,
          componentName: metadata.component,
          environment,
          ...(bindingName ? { bindingName } : {}),
        },
      },
    );
  }

  async rollbackReleaseBinding(
    entity: Entity,
    bindingName: string,
    revision: number,
    dryRun: boolean,
    message?: string,
    expectedBindingGeneration?: number,
  ): Promise<RollbackResponse> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<RollbackResponse>(
      API_ENDPOINTS.ROLLBACK_RELEASE_BINDING,
      {
        method: 'POST',
        body: {
          namespaceName: metadata.namespace,
          bindingName,
          revision,
          dryRun,
          ...(message ? { message } : {}),
          ...(expectedBindingGeneration ? { expectedBindingGeneration } : {}),
        },
      },
    );
  }

  async deleteReleaseBindingRevision(
    entity: Entity,
    bindingName: string,
    revisionName: string,
    dryRun: boolean,
  ): Promise<DeleteBindingRevisionResponse> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<DeleteBindingRevisionResponse>(
      API_ENDPOINTS.DELETE_RELEASE_BINDING_REVISION,
      {
        method: 'POST',
        body: {
          namespaceName: metadata.namespace,
          bindingName,
          revisionName,
          dryRun,
        },
      },
    );
  }

  async listResourceReleaseBindingRevisions(
    entity: Entity,
    environment: string,
    bindingName?: string,
  ): Promise<ResourceReleaseBindingRevision[]> {
    const { resourceName, namespaceName } =
      extractResourceEntityMetadata(entity);

    return this.apiFetch<ResourceReleaseBindingRevision[]>(
      API_ENDPOINTS.RESOURCE_RELEASE_BINDING_REVISIONS,
      {
        params: {
          namespaceName,
          resourceName,
          environment,
          ...(bindingName ? { bindingName } : {}),
        },
      },
    );
  }

  async rollbackResourceReleaseBinding(
    entity: Entity,
    bindingName: string,
    revision: number,
    dryRun: boolean,
    message?: string,
    expectedBindingGeneration?: number,
  ): Promise<RollbackResponse> {
    const { namespaceName } = extractResourceEntityMetadata(entity);

    return this.apiFetch<RollbackResponse>(
      API_ENDPOINTS.ROLLBACK_RESOURCE_RELEASE_BINDING,
      {
        method: 'POST',
        body: {
          namespaceName,
          bindingName,
          revision,
          dryRun,
          ...(message ? { message } : {}),
          ...(expectedBindingGeneration ? { expectedBindingGeneration } : {}),
        },
      },
    );
  }

  async deleteResourceReleaseBindingRevision(
    entity: Entity,
    bindingName: string,
    revisionName: string,
    dryRun: boolean,
  ): Promise<DeleteBindingRevisionResponse> {
    const { namespaceName } = extractResourceEntityMetadata(entity);

    return this.apiFetch<DeleteBindingRevisionResponse>(
      API_ENDPOINTS.DELETE_RESOURCE_RELEASE_BINDING_REVISION,
      {
        method: 'POST',
        body: { namespaceName, bindingName, revisionName, dryRun },
      },
    );
  }

  async listProjectReleaseBindingRevisions(
    entity: Entity,
    environment: string,
    bindingName?: string,
  ): Promise<ProjectReleaseBindingRevision[]> {
    const { projectName, namespaceName } = extractProjectEntityMetadata(entity);

    return this.apiFetch<ProjectReleaseBindingRevision[]>(
      API_ENDPOINTS.PROJECT_RELEASE_BINDING_REVISIONS,
      {
        params: {
          namespaceName,
          projectName,
          environment,
          ...(bindingName ? { bindingName } : {}),
        },
      },
    );
  }

  async rollbackProjectReleaseBinding(
    entity: Entity,
    bindingName: string,
    revision: number,
    dryRun: boolean,
    message?: string,
    expectedBindingGeneration?: number,
  ): Promise<RollbackResponse> {
    const { namespaceName } = extractProjectEntityMetadata(entity);

    return this.apiFetch<RollbackResponse>(
      API_ENDPOINTS.ROLLBACK_PROJECT_RELEASE_BINDING,
      {
        method: 'POST',
        body: {
          namespaceName,
          bindingName,
          revision,
          dryRun,
          ...(message ? { message } : {}),
          ...(expectedBindingGeneration ? { expectedBindingGeneration } : {}),
        },
      },
    );
  }

  async deleteProjectReleaseBindingRevision(
    entity: Entity,
    bindingName: string,
    revisionName: string,
    dryRun: boolean,
  ): Promise<DeleteBindingRevisionResponse> {
    const { namespaceName } = extractProjectEntityMetadata(entity);

    return this.apiFetch<DeleteBindingRevisionResponse>(
      API_ENDPOINTS.DELETE_PROJECT_RELEASE_BINDING_REVISION,
      {
        method: 'POST',
        body: { namespaceName, bindingName, revisionName, dryRun },
      },
    );
  }

  /** The namespace of the entity a binding of the given kind belongs to. */
  private bindingNamespace(entity: Entity, kind: BindingKind): string {
    if (kind === 'resource') {
      return extractResourceEntityMetadata(entity).namespaceName;
    }
    if (kind === 'project') {
      return extractProjectEntityMetadata(entity).namespaceName;
    }
    return extractEntityMetadata(entity).namespace;
  }

  async getBindingRevisionHistoryLimit(
    entity: Entity,
    kind: BindingKind,
    bindingName: string,
  ): Promise<BindingRevisionHistoryLimit> {
    return this.apiFetch<BindingRevisionHistoryLimit>(
      API_ENDPOINTS.BINDING_REVISION_HISTORY_LIMIT,
      {
        params: {
          namespaceName: this.bindingNamespace(entity, kind),
          bindingName,
          kind,
        },
      },
    );
  }

  async setBindingRevisionHistoryLimit(
    entity: Entity,
    kind: BindingKind,
    bindingName: string,
    limit: number | null,
  ): Promise<BindingRevisionHistoryLimit> {
    return this.apiFetch<BindingRevisionHistoryLimit>(
      API_ENDPOINTS.BINDING_REVISION_HISTORY_LIMIT,
      {
        method: 'PUT',
        body: {
          namespaceName: this.bindingNamespace(entity, kind),
          bindingName,
          kind,
          limit,
        },
      },
    );
  }

  async updateReleaseBinding(
    entity: Entity,
    environment: string,
    releaseName: string,
    componentTypeEnvironmentConfigs?: unknown,
    traitEnvironmentConfigs?: unknown,
    workloadOverrides?: any,
    releaseLine?: string,
    sourceEnvironment?: string,
  ): Promise<any> {
    const { component, project, namespace } = extractEntityMetadata(entity);

    const body: Record<string, unknown> = {
      namespaceName: namespace,
      projectName: project,
      componentName: component,
      environment,
      releaseName,
      ...(sourceEnvironment && { sourceEnvironment }),
    };
    Object.assign(body, releaseLineField(releaseLine));

    if (componentTypeEnvironmentConfigs !== undefined) {
      body.componentTypeEnvironmentConfigs = componentTypeEnvironmentConfigs;
    }
    if (traitEnvironmentConfigs !== undefined) {
      body.traitEnvironmentConfigs = traitEnvironmentConfigs;
    }
    if (workloadOverrides !== undefined) {
      body.workloadOverrides = workloadOverrides;
    }

    return this.apiFetch(API_ENDPOINTS.UPDATE_RELEASE_BINDING, {
      method: 'PUT',
      body,
    });
  }

  async patchReleaseBindingOverrides(
    entity: Entity,
    environment: string,
    componentTypeEnvironmentConfigs?: unknown,
    traitEnvironmentConfigs?: unknown,
    workloadOverrides?: any,
    releaseName?: string,
    releaseLine?: string,
  ): Promise<any> {
    const { component, project, namespace } = extractEntityMetadata(entity);

    const patchReq: Record<string, unknown> = {
      namespaceName: namespace,
      projectName: project,
      componentName: component,
      environment,
    };

    if (componentTypeEnvironmentConfigs !== undefined) {
      patchReq.componentTypeEnvironmentConfigs =
        componentTypeEnvironmentConfigs;
    }
    if (traitEnvironmentConfigs !== undefined) {
      patchReq.traitEnvironmentConfigs = traitEnvironmentConfigs;
    }
    if (workloadOverrides !== undefined) {
      patchReq.workloadOverrides = workloadOverrides;
    }
    if (releaseName !== undefined) {
      patchReq.releaseName = releaseName;
    }
    Object.assign(patchReq, releaseLineField(releaseLine));

    return this.apiFetch(API_ENDPOINTS.PATCH_RELEASE_BINDING, {
      method: 'PATCH',
      body: patchReq,
    });
  }

  async fetchResourceTree(
    namespaceName: string,
    releaseBindingName: string,
  ): Promise<any> {
    return this.apiFetch(API_ENDPOINTS.RESOURCE_TREE, {
      params: {
        namespaceName,
        releaseBindingName,
      },
    });
  }

  async fetchResourceEvents(
    namespaceName: string,
    releaseBindingName: string,
    resourceParams: {
      group: string;
      version: string;
      kind: string;
      name: string;
    },
  ): Promise<ResourceEventsResponse> {
    return this.apiFetch<ResourceEventsResponse>(
      API_ENDPOINTS.RESOURCE_EVENTS,
      {
        params: {
          namespaceName,
          releaseBindingName,
          group: resourceParams.group,
          version: resourceParams.version,
          kind: resourceParams.kind,
          name: resourceParams.name,
        },
      },
    );
  }

  async fetchEndpointResourceTree(
    namespaceName: string,
    endpointReleaseBindingName: string,
  ): Promise<any> {
    return this.apiFetch(API_ENDPOINTS.ENDPOINT_RESOURCE_TREE, {
      params: {
        namespaceName,
        endpointReleaseBindingName,
      },
    });
  }

  async fetchEndpointResourceEvents(
    namespaceName: string,
    endpointReleaseBindingName: string,
    resourceParams: {
      group: string;
      version: string;
      kind: string;
      name: string;
    },
  ): Promise<ResourceEventsResponse> {
    return this.apiFetch<ResourceEventsResponse>(
      API_ENDPOINTS.ENDPOINT_RESOURCE_EVENTS,
      {
        params: {
          namespaceName,
          endpointReleaseBindingName,
          group: resourceParams.group,
          version: resourceParams.version,
          kind: resourceParams.kind,
          name: resourceParams.name,
        },
      },
    );
  }

  async fetchPodLogs(
    namespaceName: string,
    releaseBindingName: string,
    params: {
      podName: string;
      sinceSeconds?: number;
    },
  ): Promise<PodLogsResponse> {
    const queryParams: Record<string, string> = {
      namespaceName,
      releaseBindingName,
      podName: params.podName,
    };
    if (params.sinceSeconds !== undefined) {
      queryParams.sinceSeconds = params.sinceSeconds.toString();
    }

    return this.apiFetch<PodLogsResponse>(API_ENDPOINTS.POD_LOGS, {
      params: queryParams,
    });
  }

  // ============================================
  // Workload Operations
  // ============================================

  async fetchWorkloadInfo(
    entity: Entity,
    releaseLine?: string,
  ): Promise<WorkloadResource> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<WorkloadResource>(API_ENDPOINTS.DEPLOYEMNT_WORKLOAD, {
      params: withReleaseLine(entityMetadataToParams(metadata), releaseLine),
    });
  }

  async applyWorkload(
    entity: Entity,
    workload: WorkloadResource,
    isNew: boolean,
    releaseLine?: string,
  ): Promise<WorkloadResource> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<WorkloadResource>(API_ENDPOINTS.DEPLOYEMNT_WORKLOAD, {
      method: 'POST',
      params: {
        ...withReleaseLine(entityMetadataToParams(metadata), releaseLine),
        isNew: String(isNew),
      },
      body: workload,
    });
  }

  // ============================================
  // Workflow Operations
  // ============================================

  async fetchWorkflowSchema(
    namespaceName: string,
    workflowName: string,
  ): Promise<WorkflowSchemaResponse> {
    return this.apiFetch<WorkflowSchemaResponse>(
      API_ENDPOINTS.WORKFLOW_SCHEMA,
      {
        params: {
          namespaceName,
          workflowName,
        },
      },
    );
  }

  async updateComponentWorkflowParameters(
    entity: Entity,
    parameters: Record<string, unknown> | null,
  ): Promise<any> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.COMPONENT_WORKFLOW_PARAMETERS, {
      method: 'PATCH',
      params: entityMetadataToParams(metadata),
      body: { parameters },
    });
  }

  // ============================================
  // Runtime Logs
  // ============================================

  async getComponentDetails(entity: Entity): Promise<{
    uid?: string;
    deletionTimestamp?: string;
    parameters?: Record<string, unknown>;
    autoDeploy?: boolean;
    latestRelease?: { name?: string; releaseHash?: string };
    conditions?: ReleaseBindingCondition[];
    hasError?: boolean;
    errorReason?: string;
    errorMessage?: string;
  }> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.COMPONENT, {
      params: entityMetadataToParams(metadata),
    });
  }

  async getProjectDetails(
    entity: Entity,
  ): Promise<{ uid?: string; deletionTimestamp?: string }> {
    const projectName = entity.metadata.name;
    const namespaceName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

    if (!projectName || !namespaceName) {
      throw new Error(
        'Missing required OpenChoreo annotations for project details. ' +
          `Required: project name and ${CHOREO_ANNOTATIONS.NAMESPACE}`,
      );
    }

    return this.apiFetch('/project', {
      params: {
        projectName,
        namespaceName,
      },
    });
  }

  async getEnvironments(entity: Entity): Promise<Environment[]> {
    const metadata = tryExtractEntityMetadata(entity);
    if (!metadata) {
      return [];
    }

    const envData = await this.apiFetch<any[]>(API_ENDPOINTS.ENVIRONMENT_INFO, {
      params: entityMetadataToParams(metadata),
    });

    // Transform the environment data to match our interface
    return envData.map((env: any) => ({
      id: env.uid || env.name,
      name: env.displayName || env.name,
      resourceName: env.resourceName || env.name,
    }));
  }

  // ============================================
  // Builds
  // ============================================

  async fetchBuilds(
    componentName: string,
    projectName: string,
    namespaceName: string,
  ): Promise<any[]> {
    try {
      return await this.apiFetch<any[]>(API_ENDPOINTS.BUILDS, {
        params: {
          componentName,
          projectName,
          namespaceName,
        },
      });
    } catch {
      return [];
    }
  }

  // ============================================
  // Other
  // ============================================

  async getCellDiagramInfo(
    entity: Entity,
    options?: {
      environmentName?: string;
      startTime?: string;
      endTime?: string;
    },
  ): Promise<any> {
    const project = entity.metadata.name;
    const namespace =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

    if (!project || !namespace) {
      return [];
    }

    return this.apiFetch(API_ENDPOINTS.CELL_DIAGRAM, {
      params: {
        projectName: project,
        namespaceName: namespace,
        ...(options?.environmentName && {
          environmentName: options.environmentName,
        }),
        ...(options?.startTime && { startTime: options.startTime }),
        ...(options?.endTime && { endTime: options.endTime }),
      },
    });
  }

  async getNamespaceCellDiagramInfo(namespaceName: string): Promise<any> {
    if (!namespaceName) {
      return undefined;
    }

    return this.apiFetch(API_ENDPOINTS.NAMESPACE_CELL_DIAGRAM, {
      params: {
        namespaceName,
      },
    });
  }

  async fetchTotalBindingsCount(components: ComponentInfo[]): Promise<number> {
    const data = await this.apiFetch<{ totalBindings: number }>(
      API_ENDPOINTS.DASHBOARD_BINDINGS_COUNT,
      {
        method: 'POST',
        body: { components },
      },
    );

    return data.totalBindings;
  }

  async fetchSecretReferences(
    entity: Entity,
  ): Promise<SecretReferencesResponse> {
    const namespaceName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

    if (!namespaceName) {
      throw new Error('Missing namespace annotation');
    }

    return this.fetchSecretReferencesByNamespace(namespaceName);
  }

  async fetchSecretReferencesByNamespace(
    namespaceName: string,
  ): Promise<SecretReferencesResponse> {
    return this.apiFetch<SecretReferencesResponse>(
      API_ENDPOINTS.SECRET_REFERENCES,
      {
        params: { namespaceName },
      },
    );
  }

  async fetchDeploymentPipeline(
    projectName: string,
    namespaceName: string,
  ): Promise<any> {
    return this.apiFetch(API_ENDPOINTS.DEPLOYMENT_PIPELINE, {
      params: {
        projectName,
        namespaceName,
      },
    });
  }

  async updateProjectPipeline(
    namespaceName: string,
    projectName: string,
    deploymentPipelineName: string,
  ): Promise<void> {
    await this.apiFetch(
      `/namespaces/${encodeURIComponent(
        namespaceName,
      )}/projects/${encodeURIComponent(projectName)}/deployment-pipeline`,
      {
        method: 'PUT',
        body: { deploymentPipelineName },
      },
    );
  }

  // ============================================
  // Traits Operations
  // ============================================

  async fetchComponentTraits(entity: Entity): Promise<ComponentTrait[]> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<ComponentTrait[]>(API_ENDPOINTS.COMPONENT_TRAITS, {
      params: entityMetadataToParams(metadata),
    });
  }

  async updateComponentTraits(
    entity: Entity,
    traits: ComponentTrait[],
  ): Promise<ComponentTrait[]> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch<ComponentTrait[]>(API_ENDPOINTS.COMPONENT_TRAITS, {
      method: 'PUT',
      body: {
        namespaceName: metadata.namespace,
        projectName: metadata.project,
        componentName: metadata.component,
        traits,
      },
    });
  }

  // ============================================
  // Release Line Operations
  // ============================================

  async fetchReleaseLine(
    entity: Entity,
    releaseLineName: string,
  ): Promise<ReleaseLineResource> {
    const metadata = extractEntityMetadata(entity);
    const response = await this.apiFetch<{ data: ReleaseLineResource }>(
      API_ENDPOINTS.RELEASE_LINE,
      {
        params: {
          namespaceName: metadata.namespace,
          componentName: metadata.component,
          releaseLineName,
        },
      },
    );
    return response.data;
  }

  async createReleaseLine(
    entity: Entity,
    releaseLineName: string,
    overrides: ReleaseLineOverrides = {},
    description?: string,
  ): Promise<ReleaseLineResource> {
    const metadata = extractEntityMetadata(entity);
    const releaseLine = buildReleaseLineResource(
      metadata,
      releaseLineName,
      overrides,
    );
    if (description) {
      releaseLine.metadata.annotations = {
        'openriti.dev/description': description,
      };
    }
    const response = await this.apiFetch<{ data: ReleaseLineResource }>(
      API_ENDPOINTS.RELEASE_LINES,
      {
        method: 'POST',
        body: {
          namespaceName: metadata.namespace,
          componentName: metadata.component,
          releaseLine,
        },
      },
    );
    return response.data;
  }

  async updateReleaseLine(
    entity: Entity,
    releaseLineName: string,
    overrides: ReleaseLineOverrides,
  ): Promise<ReleaseLineResource> {
    const metadata = extractEntityMetadata(entity);
    const response = await this.apiFetch<{ data: ReleaseLineResource }>(
      API_ENDPOINTS.RELEASE_LINE,
      {
        method: 'PUT',
        body: {
          namespaceName: metadata.namespace,
          componentName: metadata.component,
          releaseLineName,
          releaseLine: buildReleaseLineResource(
            metadata,
            releaseLineName,
            overrides,
          ),
        },
      },
    );
    return response.data;
  }

  async replaceReleaseLine(
    entity: Entity,
    releaseLine: ReleaseLineResource,
  ): Promise<ReleaseLineResource> {
    const metadata = extractEntityMetadata(entity);
    const response = await this.apiFetch<{ data: ReleaseLineResource }>(
      API_ENDPOINTS.RELEASE_LINE,
      {
        method: 'PUT',
        body: {
          namespaceName: metadata.namespace,
          componentName: metadata.component,
          releaseLineName: releaseLine.metadata.name,
          releaseLine,
        },
      },
    );
    return response.data;
  }

  async deleteReleaseLine(
    entity: Entity,
    releaseLineName: string,
  ): Promise<void> {
    const metadata = extractEntityMetadata(entity);
    await this.apiFetch(API_ENDPOINTS.RELEASE_LINE, {
      method: 'DELETE',
      params: {
        namespaceName: metadata.namespace,
        componentName: metadata.component,
        releaseLineName,
      },
    });
  }

  async fetchComponentTypeSchema(
    entity: Entity,
  ): Promise<{ success: boolean; data?: Record<string, unknown> }> {
    const metadata = extractEntityMetadata(entity);
    const componentTypeName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT_TYPE] || '';
    const componentTypeKind =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT_TYPE_KIND] ||
      '';

    // Extract the CT name from the annotation (format: "workloadType/ctName")
    const ctName = componentTypeName.includes('/')
      ? componentTypeName.split('/').pop()!
      : componentTypeName;

    if (componentTypeKind === 'ClusterComponentType') {
      return this.apiFetch(API_ENDPOINTS.CLUSTER_COMPONENT_TYPE_SCHEMA, {
        params: { cctName: ctName },
      });
    }

    return this.apiFetch(API_ENDPOINTS.COMPONENT_TYPE_SCHEMA, {
      params: {
        namespaceName: metadata.namespace,
        ctName,
      },
    });
  }

  async fetchResourceTypeSchema(
    entity: Entity,
  ): Promise<{ success: boolean; data?: Record<string, unknown> }> {
    // Resource entities don't carry the COMPONENT annotation that
    // extractEntityMetadata requires, so pull just what's needed here.
    const namespaceName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];
    const rtName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.RESOURCE_TYPE] || '';
    const rtKind =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.RESOURCE_TYPE_KIND] ||
      '';

    if (!rtName) {
      throw new Error(
        `Missing ${CHOREO_ANNOTATIONS.RESOURCE_TYPE} annotation on entity`,
      );
    }

    if (rtKind === 'ClusterResourceType') {
      return this.apiFetch(API_ENDPOINTS.CLUSTER_RESOURCE_TYPE_SCHEMA, {
        params: { crtName: rtName },
      });
    }

    if (!namespaceName) {
      throw new Error(
        `Missing ${CHOREO_ANNOTATIONS.NAMESPACE} annotation on entity`,
      );
    }

    return this.apiFetch(API_ENDPOINTS.RESOURCE_TYPE_SCHEMA, {
      params: {
        namespaceName,
        rtName,
      },
    });
  }

  async fetchResourceTypeOutputs(
    entity: Entity,
  ): Promise<{ success: boolean; data?: ResourceTypeOutput[] }> {
    // Mirrors fetchResourceTypeSchema's dispatch: Resource entities carry
    // RESOURCE_TYPE + RESOURCE_TYPE_KIND annotations identifying the
    // (Cluster)ResourceType that owns the outputs contract.
    const namespaceName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];
    const rtName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.RESOURCE_TYPE] || '';
    const rtKind =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.RESOURCE_TYPE_KIND] ||
      '';

    if (!rtName) {
      throw new Error(
        `Missing ${CHOREO_ANNOTATIONS.RESOURCE_TYPE} annotation on entity`,
      );
    }

    if (rtKind === 'ClusterResourceType') {
      return this.apiFetch(API_ENDPOINTS.CLUSTER_RESOURCE_TYPE_OUTPUTS, {
        params: { crtName: rtName },
      });
    }

    if (!namespaceName) {
      throw new Error(
        `Missing ${CHOREO_ANNOTATIONS.NAMESPACE} annotation on entity`,
      );
    }

    return this.apiFetch(API_ENDPOINTS.RESOURCE_TYPE_OUTPUTS, {
      params: {
        namespaceName,
        rtName,
      },
    });
  }

  async fetchResourceReleaseSchema(
    namespaceName: string,
    releaseName: string,
    section: 'parameters' | 'environmentConfigs',
  ): Promise<{ success: boolean; data?: Record<string, unknown> }> {
    return this.apiFetch(API_ENDPOINTS.RESOURCE_RELEASE_SCHEMA, {
      params: { namespaceName, releaseName, section },
    });
  }

  async updateComponentConfig(
    entity: Entity,
    traits?: ComponentTrait[],
    parameters?: Record<string, unknown>,
  ): Promise<any> {
    const metadata = extractEntityMetadata(entity);

    return this.apiFetch(API_ENDPOINTS.COMPONENT_CONFIG, {
      method: 'PUT',
      body: {
        namespaceName: metadata.namespace,
        componentName: metadata.component,
        ...(traits !== undefined && { traits }),
        ...(parameters !== undefined && { parameters }),
      },
    });
  }

  async fetchTraitsByNamespace(
    namespaceName: string,
    page: number = 1,
    pageSize: number = 100,
  ): Promise<any> {
    return this.apiFetch(API_ENDPOINTS.TRAITS, {
      params: {
        namespaceName,
        page: page.toString(),
        pageSize: pageSize.toString(),
      },
    });
  }

  async fetchTraitSchemaByNamespace(
    namespaceName: string,
    traitName: string,
  ): Promise<any> {
    return this.apiFetch(API_ENDPOINTS.TRAIT_SCHEMA, {
      params: { namespaceName, traitName },
    });
  }

  async fetchClusterTraits(): Promise<any> {
    return this.apiFetch(API_ENDPOINTS.CLUSTER_TRAITS);
  }

  async fetchClusterTraitSchema(clusterTraitName: string): Promise<any> {
    return this.apiFetch(API_ENDPOINTS.CLUSTER_TRAIT_SCHEMA, {
      params: { clusterTraitName },
    });
  }

  // ============================================
  // Authorization Operations
  // ============================================

  async listActions(): Promise<ActionInfo[]> {
    const response = await this.apiFetch<{ data: ActionInfo[] }>(
      API_ENDPOINTS.AUTHZ_ACTIONS,
    );
    return response.data || [];
  }

  async listUserTypes(): Promise<UserTypeConfig[]> {
    const response = await this.apiFetch<{ data: UserTypeConfig[] }>(
      API_ENDPOINTS.USER_TYPES,
    );
    return response.data || [];
  }

  // ============================================
  // Platform Operations
  // ============================================

  async getPlatformVersion(): Promise<PlatformVersion> {
    return this.apiFetch<PlatformVersion>(API_ENDPOINTS.PLATFORM_VERSION);
  }

  // ============================================
  // Hierarchy Data Operations
  // ============================================

  async listNamespaces(): Promise<NamespaceSummary[]> {
    const response = await this.apiFetch<{ data: NamespaceSummary[] }>(
      API_ENDPOINTS.NAMESPACES,
    );
    return response.data || [];
  }

  async listProjects(namespaceName: string): Promise<ProjectSummary[]> {
    const response = await this.apiFetch<{ data: ProjectSummary[] }>(
      `/namespaces/${encodeURIComponent(namespaceName)}/projects`,
    );
    return response.data || [];
  }

  async listComponents(
    namespaceName: string,
    projectName: string,
  ): Promise<ComponentSummary[]> {
    const response = await this.apiFetch<{ data: ComponentSummary[] }>(
      `/namespaces/${encodeURIComponent(
        namespaceName,
      )}/projects/${encodeURIComponent(projectName)}/components`,
    );
    return response.data || [];
  }

  async fetchDataPlaneDetails(
    namespaceName: string,
    dataplaneName: string,
  ): Promise<any> {
    const response = await this.apiFetch<any>(
      `/dataplanes/${encodeURIComponent(
        dataplaneName,
      )}?namespaceName=${encodeURIComponent(namespaceName)}`,
    );
    return response;
  }

  // ============================================
  // Entity Delete Operations
  // ============================================

  async deleteComponent(entity: Entity): Promise<void> {
    const { component, project, namespace } = extractEntityMetadata(entity);

    await this.apiFetch(
      `/namespaces/${encodeURIComponent(
        namespace,
      )}/projects/${encodeURIComponent(
        project,
      )}/components/${encodeURIComponent(component)}`,
      {
        method: 'DELETE',
      },
    );
  }
  // Cluster Roles Operations
  // ============================================

  async listClusterRoles(): Promise<ClusterRole[]> {
    const response = await this.apiFetch<{ data: ClusterRole[] }>(
      API_ENDPOINTS.CLUSTER_ROLES,
    );
    return response.data || [];
  }

  async getClusterRole(name: string): Promise<ClusterRole> {
    const response = await this.apiFetch<{ data: ClusterRole }>(
      `${API_ENDPOINTS.CLUSTER_ROLES}/${encodeURIComponent(name)}`,
    );
    return response.data;
  }

  async createClusterRole(role: ClusterRole): Promise<ClusterRole> {
    const response = await this.apiFetch<{ data: ClusterRole }>(
      API_ENDPOINTS.CLUSTER_ROLES,
      {
        method: 'POST',
        body: role,
      },
    );
    return response.data;
  }

  async updateClusterRole(
    name: string,
    role: Partial<ClusterRole>,
  ): Promise<ClusterRole> {
    const response = await this.apiFetch<{ data: ClusterRole }>(
      `${API_ENDPOINTS.CLUSTER_ROLES}/${encodeURIComponent(name)}`,
      {
        method: 'PUT',
        body: role,
      },
    );
    return response.data;
  }

  async deleteClusterRole(name: string): Promise<void> {
    await this.apiFetch(
      `${API_ENDPOINTS.CLUSTER_ROLES}/${encodeURIComponent(name)}`,
      {
        method: 'DELETE',
      },
    );
  }

  // ============================================
  // Custom Annotation Operations
  // ============================================

  async fetchEntityAnnotations(
    entity: Entity,
  ): Promise<Record<string, string>> {
    const entityRef = stringifyEntityRef(entity);
    const result = await this.apiFetch<{
      annotations: Record<string, string>;
    }>(API_ENDPOINTS.ENTITY_ANNOTATIONS, {
      params: { entityRef },
    });
    return result.annotations;
  }

  async updateEntityAnnotations(
    entity: Entity,
    annotations: Record<string, string | null>,
  ): Promise<Record<string, string>> {
    const entityRef = stringifyEntityRef(entity);
    const result = await this.apiFetch<{
      annotations: Record<string, string>;
    }>(API_ENDPOINTS.ENTITY_ANNOTATIONS, {
      method: 'PATCH',
      body: { entityRef, annotations },
    });
    return result.annotations;
  }

  async deleteProject(entity: Entity): Promise<void> {
    const project = entity.metadata.name;
    const namespaceName =
      entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE];

    if (!project || !namespaceName) {
      throw new Error(
        'Missing required OpenChoreo annotations for project deletion. ' +
          `Required: project name and ${CHOREO_ANNOTATIONS.NAMESPACE}`,
      );
    }

    await this.apiFetch(
      `/namespaces/${encodeURIComponent(
        namespaceName,
      )}/projects/${encodeURIComponent(project)}`,
      {
        method: 'DELETE',
      },
    );
  }
  async deleteNamespace(entity: Entity): Promise<void> {
    const namespaceName = entity.metadata.name;
    if (!namespaceName) {
      throw new Error('Missing namespace name for deletion.');
    }

    await this.apiFetch(`/namespaces/${encodeURIComponent(namespaceName)}`, {
      method: 'DELETE',
    });
  }

  // ============================================
  // Namespace Roles Operations
  // ============================================

  async listNamespaceRoles(namespace: string): Promise<NamespaceRole[]> {
    const response = await this.apiFetch<{ data: NamespaceRole[] }>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(namespace)}/roles`,
    );
    return response.data || [];
  }

  async getNamespaceRole(
    namespace: string,
    name: string,
  ): Promise<NamespaceRole> {
    const response = await this.apiFetch<{ data: NamespaceRole }>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/roles/${encodeURIComponent(name)}`,
    );
    return response.data;
  }

  async createNamespaceRole(role: NamespaceRole): Promise<NamespaceRole> {
    const response = await this.apiFetch<{ data: NamespaceRole }>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(role.namespace)}/roles`,
      {
        method: 'POST',
        body: role,
      },
    );
    return response.data;
  }

  async updateNamespaceRole(
    namespace: string,
    name: string,
    role: Partial<NamespaceRole>,
  ): Promise<NamespaceRole> {
    const response = await this.apiFetch<{ data: NamespaceRole }>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/roles/${encodeURIComponent(name)}`,
      {
        method: 'PUT',
        body: role,
      },
    );
    return response.data;
  }

  async deleteNamespaceRole(namespace: string, name: string): Promise<void> {
    await this.apiFetch(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/roles/${encodeURIComponent(name)}`,
      {
        method: 'DELETE',
      },
    );
  }

  // ============================================
  // Cluster Role Bindings Operations
  // ============================================

  async listClusterRoleBindings(
    filters?: ClusterRoleBindingFilters,
  ): Promise<ClusterRoleBinding[]> {
    const params = new URLSearchParams();
    if (filters?.roleName) {
      params.set('roleName', filters.roleName);
    }
    if (filters?.claim) {
      params.set('claim', filters.claim);
    }
    if (filters?.value) {
      params.set('value', filters.value);
    }
    if (filters?.effect) {
      params.set('effect', filters.effect);
    }
    const queryString = params.toString();
    const url = queryString
      ? `${API_ENDPOINTS.CLUSTER_ROLE_BINDINGS}?${queryString}`
      : API_ENDPOINTS.CLUSTER_ROLE_BINDINGS;

    const response = await this.apiFetch<{ data: ClusterRoleBinding[] }>(url);
    return response.data || [];
  }

  async getClusterRoleBinding(name: string): Promise<ClusterRoleBinding> {
    const response = await this.apiFetch<{ data: ClusterRoleBinding }>(
      `${API_ENDPOINTS.CLUSTER_ROLE_BINDINGS}/${encodeURIComponent(name)}`,
    );
    return response.data;
  }

  async createClusterRoleBinding(
    binding: ClusterRoleBindingRequest,
  ): Promise<ClusterRoleBinding> {
    const response = await this.apiFetch<{ data: ClusterRoleBinding }>(
      API_ENDPOINTS.CLUSTER_ROLE_BINDINGS,
      {
        method: 'POST',
        body: binding,
      },
    );
    return response.data;
  }

  async updateClusterRoleBinding(
    name: string,
    binding: Partial<ClusterRoleBindingRequest>,
  ): Promise<ClusterRoleBinding> {
    const response = await this.apiFetch<{ data: ClusterRoleBinding }>(
      `${API_ENDPOINTS.CLUSTER_ROLE_BINDINGS}/${encodeURIComponent(name)}`,
      {
        method: 'PUT',
        body: binding,
      },
    );
    return response.data;
  }

  async deleteClusterRoleBinding(name: string): Promise<void> {
    await this.apiFetch(
      `${API_ENDPOINTS.CLUSTER_ROLE_BINDINGS}/${encodeURIComponent(name)}`,
      {
        method: 'DELETE',
      },
    );
  }

  // ============================================
  // Namespace Role Bindings Operations
  // ============================================

  async listNamespaceRoleBindings(
    namespace: string,
    filters?: NamespaceRoleBindingFilters,
  ): Promise<NamespaceRoleBinding[]> {
    const params = new URLSearchParams();
    if (filters?.roleName) {
      params.set('roleName', filters.roleName);
    }
    if (filters?.roleNamespace) {
      params.set('roleNamespace', filters.roleNamespace);
    }
    if (filters?.claim) {
      params.set('claim', filters.claim);
    }
    if (filters?.value) {
      params.set('value', filters.value);
    }
    if (filters?.effect) {
      params.set('effect', filters.effect);
    }
    const queryString = params.toString();
    const baseUrl = `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
      namespace,
    )}/rolebindings`;
    const url = queryString ? `${baseUrl}?${queryString}` : baseUrl;

    const response = await this.apiFetch<{ data: NamespaceRoleBinding[] }>(url);
    return response.data || [];
  }

  async getNamespaceRoleBinding(
    namespace: string,
    name: string,
  ): Promise<NamespaceRoleBinding> {
    const response = await this.apiFetch<{ data: NamespaceRoleBinding }>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/rolebindings/${encodeURIComponent(name)}`,
    );
    return response.data;
  }

  async createNamespaceRoleBinding(
    namespace: string,
    binding: NamespaceRoleBindingRequest,
  ): Promise<NamespaceRoleBinding> {
    const response = await this.apiFetch<{ data: NamespaceRoleBinding }>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/rolebindings`,
      {
        method: 'POST',
        body: binding,
      },
    );
    return response.data;
  }

  async updateNamespaceRoleBinding(
    namespace: string,
    name: string,
    binding: NamespaceRoleBindingRequest,
  ): Promise<NamespaceRoleBinding> {
    const response = await this.apiFetch<{ data: NamespaceRoleBinding }>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/rolebindings/${encodeURIComponent(name)}`,
      {
        method: 'PUT',
        body: binding,
      },
    );
    return response.data;
  }

  async deleteNamespaceRoleBinding(
    namespace: string,
    name: string,
  ): Promise<void> {
    await this.apiFetch(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/rolebindings/${encodeURIComponent(name)}`,
      {
        method: 'DELETE',
      },
    );
  }

  // ============================================
  // Binding Lookup & Force-Delete Operations
  // ============================================

  async listBindingsForClusterRole(name: string): Promise<RoleBindingsLookup> {
    return this.apiFetch<RoleBindingsLookup>(
      `${API_ENDPOINTS.CLUSTER_ROLES}/${encodeURIComponent(name)}/bindings`,
    );
  }

  async listBindingsForNamespaceRole(
    namespace: string,
    name: string,
  ): Promise<RoleBindingsLookup> {
    return this.apiFetch<RoleBindingsLookup>(
      `${API_ENDPOINTS.NAMESPACES}/${encodeURIComponent(
        namespace,
      )}/roles/${encodeURIComponent(name)}/bindings`,
    );
  }

  // ============================================
  // Secrets Operations
  // ============================================

  async listSecrets(namespaceName: string): Promise<SecretsListResponse> {
    return this.apiFetch<SecretsListResponse>(API_ENDPOINTS.SECRETS, {
      params: { namespaceName },
    });
  }

  async getSecret(namespaceName: string, secretName: string): Promise<Secret> {
    return this.apiFetch<Secret>(
      `${API_ENDPOINTS.SECRETS}/${encodeURIComponent(secretName)}`,
      {
        params: { namespaceName },
      },
    );
  }

  async createSecret(
    namespaceName: string,
    request: CreateSecretRequest,
  ): Promise<Secret> {
    return this.apiFetch<Secret>(API_ENDPOINTS.SECRETS, {
      method: 'POST',
      params: { namespaceName },
      body: request,
    });
  }

  async updateSecret(
    namespaceName: string,
    secretName: string,
    request: UpdateSecretRequest,
  ): Promise<Secret> {
    return this.apiFetch<Secret>(
      `${API_ENDPOINTS.SECRETS}/${encodeURIComponent(secretName)}`,
      {
        method: 'PUT',
        params: { namespaceName },
        body: request,
      },
    );
  }

  async deleteSecret(namespaceName: string, secretName: string): Promise<void> {
    await this.apiFetch<void>(
      `${API_ENDPOINTS.SECRETS}/${encodeURIComponent(secretName)}`,
      {
        method: 'DELETE',
        params: { namespaceName },
      },
    );
  }

  // ============================================
  // Platform Resource Definition Operations
  // ============================================

  async getResourceDefinition(
    kind: PlatformResourceKind,
    namespaceName: string,
    resourceName: string,
  ): Promise<Record<string, unknown>> {
    const params: Record<string, string> = {
      kind,
      resourceName,
    };

    if (!CLUSTER_SCOPED_RESOURCE_KINDS.has(kind)) {
      params.namespaceName = namespaceName;
    }

    const response = await this.apiFetch<{
      success: boolean;
      data?: Record<string, unknown>;
    }>(API_ENDPOINTS.PLATFORM_RESOURCE_DEFINITION, {
      params,
    });

    if (!response.data) {
      throw new Error(`No data returned for ${kind} ${resourceName}`);
    }

    return response.data;
  }

  async updateResourceDefinition(
    kind: PlatformResourceKind,
    namespaceName: string,
    resourceName: string,
    resource: Record<string, unknown>,
  ): Promise<ResourceCRUDResponse> {
    const params: Record<string, string> = {
      kind,
      resourceName,
    };

    if (!CLUSTER_SCOPED_RESOURCE_KINDS.has(kind)) {
      params.namespaceName = namespaceName;
    }

    const response = await this.apiFetch<{
      success: boolean;
      data?: ResourceCRUDResponse;
    }>(API_ENDPOINTS.PLATFORM_RESOURCE_DEFINITION, {
      method: 'PUT',
      params,
      body: { resource },
    });

    if (!response.data) {
      throw new Error(`Failed to update ${kind} ${resourceName}`);
    }

    return response.data;
  }

  async execInit(params: {
    namespaceName: string;
    projectName: string;
    componentName: string;
    environment: string;
    podName?: string;
    containerName?: string;
    releaseLine?: string;
  }): Promise<{ sessionId: string; ttlSeconds: number }> {
    return this.apiFetch<{ sessionId: string; ttlSeconds: number }>(
      '/exec/init',
      {
        method: 'POST',
        body: params,
      },
    );
  }

  async deleteResourceDefinition(
    kind: PlatformResourceKind,
    namespaceName: string,
    resourceName: string,
  ): Promise<ResourceCRUDResponse> {
    const params: Record<string, string> = {
      kind,
      resourceName,
    };

    if (!CLUSTER_SCOPED_RESOURCE_KINDS.has(kind)) {
      params.namespaceName = namespaceName;
    }

    const response = await this.apiFetch<{
      success: boolean;
      data?: ResourceCRUDResponse;
    }>(API_ENDPOINTS.PLATFORM_RESOURCE_DEFINITION, {
      method: 'DELETE',
      params,
    });

    if (!response.data) {
      throw new Error(`Failed to delete ${kind} ${resourceName}`);
    }

    return response.data;
  }
}
