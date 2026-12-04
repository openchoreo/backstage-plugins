import { LoggerService } from '@backstage/backend-plugin-api';
import { ConflictError, InputError, NotFoundError } from '@backstage/errors';
import {
  EnvironmentService,
  Environment,
  EndpointInfo,
  ResourceEnvironment,
  ResourceBindingOutput,
  ProjectEnvironment,
  EndpointEnvironment,
} from '../../types';
import {
  createOpenChoreoApiClient,
  assertApiResponse,
  fetchAllPages,
  type OpenChoreoComponents,
} from '@openchoreo/openchoreo-client-node';
import {
  isSameReleaseLine,
  type EnvironmentResponse,
  type ReleaseBindingResponse,
} from '@openchoreo/backstage-plugin-common';
import {
  transformEnvironment,
  transformDeploymentPipeline,
  transformReleaseBinding,
} from '../transformers';
import { deriveBindingStatusDetailed } from '../transformers/release-binding';
import { transformResolvedEndpointBackends } from '../transformers/endpoint-release-binding';
import {
  deriveProjectDeploymentStatus,
  type ProjectDeploymentStatus,
} from '../transformers/project-release-binding';
import { scopedName } from '../releaseLineNames';
import { toEndpointInvokeURLs } from './endpointUrls';

import { applyComponentEndpointUrls } from './componentEndpointUrls';
import { listComponentEndpoints } from '../EndpointService/componentEndpoints';

type ModelsEnvironment = EnvironmentResponse;

type NewReleaseBinding = OpenChoreoComponents['schemas']['ReleaseBinding'];

type NewResourceReleaseBinding =
  OpenChoreoComponents['schemas']['ResourceReleaseBinding'];

type NewResource = OpenChoreoComponents['schemas']['ResourceInstance'];

type NewProjectReleaseBinding =
  OpenChoreoComponents['schemas']['ProjectReleaseBinding'];

type NewProject = OpenChoreoComponents['schemas']['Project'];

type NewEndpointReleaseBinding =
  OpenChoreoComponents['schemas']['EndpointReleaseBinding'];

type NewEndpoint = OpenChoreoComponents['schemas']['Endpoint'];

type OpenChoreoApiClient = ReturnType<typeof createOpenChoreoApiClient>;

/**
 * Thrown when the deployment pipeline that governs a component/project/resource
 * cannot be resolved (the owning project has no `deploymentPipelineRef`, or the
 * referenced pipeline could not be fetched). Deployment views must surface this
 * as an error rather than silently falling back to every environment in the
 * namespace. Extends `NotFoundError` (→ HTTP 404) but keeps a distinct class
 * identity so it can be re-thrown precisely without also re-throwing unrelated
 * 404s raised by `assertApiResponse`.
 */
export class PipelineUnavailableError extends NotFoundError {
  constructor(message: string) {
    super(message);
    // Keep the wire name as NotFoundError so the backend error handler maps it
    // to a 404; `instanceof` still identifies our own errors.
    this.name = 'NotFoundError';
  }
}

/**
 * Surfaces auth failures (401/403) encountered while resolving the deployment
 * pipeline as thrown Backstage errors.
 */
function assertPipelineFetchAllowed(
  result: { data?: unknown; error?: unknown; response: Response },
  context: string,
): void {
  if (result.response.status === 401 || result.response.status === 403) {
    assertApiResponse(result, context);
  }
}

/**
 * Extracts the environment name from a sourceEnvironmentRef which may be
 * a plain string (old API) or an object { kind, name } (new API).
 */
function getSourceEnvName(ref: unknown): string {
  if (typeof ref === 'string') return ref;
  if (ref && typeof ref === 'object' && 'name' in ref) {
    return (ref as { name: string }).name;
  }
  return '';
}

/**
 * Name a new ReleaseBinding of a component gets in an environment, as OpenChoreo
 * names it. Existing bindings are found by owner instead, since bindings created
 * elsewhere may be named otherwise.
 */
function releaseBindingName(
  componentName: string,
  environment: string,
  releaseLine?: string,
): string {
  return scopedName(componentName, releaseLine, environment);
}

/** The owner of a component's bindings on a line, for messages. */
function describeOwner(componentName: string, releaseLine?: string): string {
  return releaseLine
    ? `release line ${releaseLine} of component ${componentName}`
    : `component ${componentName}`;
}

/**
 * Service for managing and retrieving environment-related information for deployments.
 * This service handles fetching environment details from the OpenChoreo API.
 * All methods require a user token to be passed for authentication.
 */
export class EnvironmentInfoService implements EnvironmentService {
  private readonly logger: LoggerService;
  private readonly baseUrl: string;

  public constructor(logger: LoggerService, baseUrl: string) {
    this.logger = logger;
    this.baseUrl = baseUrl;
  }

  static create(
    logger: LoggerService,
    baseUrl: string,
  ): EnvironmentInfoService {
    return new EnvironmentInfoService(logger, baseUrl);
  }

  /**
   * Fetches deployment information for a specific component in a project.
   * This method retrieves detailed information about deployments across different environments
   * using the bindings API, including their status, deployment time, images, and endpoints.
   * Environments are returned in the order defined by the deployment pipeline.
   *
   * @param {Object} request - The request parameters
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.componentName - Name of the component to fetch deployment info for
   * @param {string} request.namespaceName - Name of the namespace owning the project
   * @returns {Promise<Environment[]>} Array of environments with their deployment information
   * @throws {Error} When there's an error fetching data from the API
   */
  async fetchDeploymentInfo(
    request: {
      projectName: string;
      componentName: string;
      namespaceName: string;
      releaseLine?: string;
    },
    token?: string,
  ): Promise<Environment[]> {
    const startTime = Date.now();
    try {
      this.logger.debug(
        `Starting environment fetch for component: ${request.componentName}`,
      );

      const createTimedPromise = <T>(promise: Promise<T>, name: string) => {
        const start = Date.now();
        return promise
          .then(result => ({
            type: name,
            result,
            duration: Date.now() - start,
          }))
          .catch(error => {
            if (
              error.name === 'NotAllowedError' ||
              error.name === 'AuthenticationError'
            ) {
              throw error;
            }
            const duration = Date.now() - start;
            if (name === 'bindings') {
              this.logger.warn(
                `Failed to fetch bindings for component ${request.componentName}: ${error}`,
              );
              return { type: name, result: [] as any, duration };
            } else if (name === 'pipeline') {
              this.logger.warn(
                `No deployment pipeline found for project ${request.projectName}, using default ordering`,
              );
              return { type: name, result: null as any, duration };
            }
            throw error;
          });
      };

      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      // Fetch environments with cursor-based pagination
      const environmentsPromise = createTimedPromise(
        fetchAllPages(cursor =>
          client
            .GET('/api/v1/namespaces/{namespaceName}/environments', {
              params: {
                path: { namespaceName: request.namespaceName },
                query: { limit: 100, cursor },
              },
            })
            .then(res => {
              assertApiResponse(res, 'fetch environments');
              return res.data;
            }),
        ),
        'environments',
      );

      // Fetch release bindings filtered by component (not paginated)
      const bindingsPromise = createTimedPromise(
        fetchAllPages(cursor =>
          client
            .GET('/api/v1/namespaces/{namespaceName}/releasebindings', {
              params: {
                path: { namespaceName: request.namespaceName },
                query: {
                  component: request.componentName,
                  limit: 100,
                  cursor,
                },
              },
            })
            .then(res => {
              assertApiResponse(res, 'fetch release bindings');
              return res.data;
            }),
        ),
        'bindings',
      );

      // Fetch project-specific deployment pipeline
      const pipelinePromise = createTimedPromise(
        (async () => {
          // First, fetch the project to get its pipeline reference
          const {
            data: project,
            error: projectError,
            response: projectResponse,
          } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/projects/{projectName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  projectName: request.projectName,
                },
              },
            },
          );
          assertPipelineFetchAllowed(
            {
              data: project,
              error: projectError,
              response: projectResponse,
            },
            'fetch project',
          );
          if (
            projectError ||
            !projectResponse.ok ||
            !project?.spec?.deploymentPipelineRef?.name
          ) {
            return null;
          }

          // Then fetch the specific deployment pipeline by name
          const pipelineName = project.spec.deploymentPipelineRef.name;
          const { data, error, response } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/deploymentpipelines/{deploymentPipelineName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  deploymentPipelineName: pipelineName,
                },
              },
            },
          );
          assertPipelineFetchAllowed(
            { data, error, response },
            'fetch deployment pipeline',
          );
          if (error || !response.ok) {
            return null;
          }
          return transformDeploymentPipeline(data!);
        })(),
        'pipeline',
      );

      const fetchStart = Date.now();
      const [environmentsResult, bindingsResult, pipelineResult] =
        await Promise.all([
          environmentsPromise,
          bindingsPromise,
          pipelinePromise,
        ]);
      const fetchEnd = Date.now();

      this.logger.debug(
        `API call timings - Environments: ${environmentsResult.duration}ms, Bindings: ${bindingsResult.duration}ms, Pipeline: ${pipelineResult.duration}ms`,
      );
      this.logger.debug(
        `Total parallel API calls completed in ${fetchEnd - fetchStart}ms`,
      );

      const newEnvironments = environmentsResult.result;
      const newBindings = bindingsResult.result as NewReleaseBinding[];
      const deploymentPipeline = pipelineResult.result;

      if (!newEnvironments || newEnvironments.length === 0) {
        this.logger.warn('No environments found in API response');
        return [];
      }

      if (!deploymentPipeline) {
        throw new PipelineUnavailableError(
          `The deployment pipeline for project "${request.projectName}" could not be loaded. It may be missing or misconfigured.`,
        );
      }

      // Transform new K8s-style environments to legacy shape
      const environments = newEnvironments.map(transformEnvironment);

      // Transform new K8s-style bindings to legacy shape, scoped to the
      // release line, or to the main line when none is given.
      const bindings: ReleaseBindingResponse[] = newBindings
        .map(transformReleaseBinding)
        .filter(binding =>
          isSameReleaseLine(binding.releaseLine, request.releaseLine),
        );

      // Enrich with per-env project-deployment status: whether the owning
      // project is deployed in each environment (its cell namespace exists),
      // which a component requires before it can run there. Fetched after the
      // main batch — it's a fail-open enrichment, so serialising it keeps the
      // hot path's parallel fetches intact and never blocks a deploy on a
      // transient error. `null` (any failure, incl. a 403) → treat every env
      // as project-deployed.
      const projectBindings = await this.fetchProjectBindingsForStatus(
        client,
        request.namespaceName,
        request.projectName,
      );

      // Transform environment data with bindings and promotion information
      const transformStart = Date.now();
      const transformed = this.transformEnvironmentDataWithBindings(
        environments,
        bindings,
        deploymentPipeline,
        projectBindings,
      );
      const transformEnd = Date.now();

      // Workload endpoints the line's own Endpoints expose take their URLs
      // from those Endpoints; everything else keeps the ReleaseBinding's.
      const result = await this.overlayComponentEndpointUrls(
        client,
        request,
        transformed,
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Environment fetch completed for ${request.componentName}: ` +
          `Individual API calls (Env: ${environmentsResult.duration}ms, Bind: ${bindingsResult.duration}ms, Pipeline: ${pipelineResult.duration}ms), ` +
          `Parallel execution: ${fetchEnd - fetchStart}ms, ` +
          `Transform: ${transformEnd - transformStart}ms, ` +
          `Total: ${totalTime}ms`,
      );

      return result;
    } catch (error: unknown) {
      if (
        error instanceof PipelineUnavailableError ||
        (error instanceof Error &&
          (error.name === 'NotAllowedError' ||
            error.name === 'AuthenticationError'))
      ) {
        throw error;
      }
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching deployment info for ${request.projectName} (${totalTime}ms):`,
        error as Error,
      );
      return [];
    }
  }

  private transformEnvironmentDataWithBindings(
    environmentData: ModelsEnvironment[],
    bindings: ReleaseBindingResponse[],
    deploymentPipeline: any | null,
    // Owning project's ProjectReleaseBindings, or `null` when the fetch
    // failed (fail-open — every env is treated as project-deployed).
    projectBindings: NewProjectReleaseBinding[] | null,
  ): Environment[] {
    // Create maps for easy lookup
    const envMap = new Map<string, ModelsEnvironment>();
    const envNameMap = new Map<string, string>(); // lowercase -> actual name
    const bindingsByEnv = new Map<string, ReleaseBindingResponse>();

    // Build environment maps
    for (const env of environmentData) {
      const displayName = env.displayName || env.name;
      envMap.set(displayName, env);
      envMap.set(displayName.toLowerCase(), env);
      envNameMap.set(displayName.toLowerCase(), displayName);
      // Also index by K8s resource name so pipeline refs resolve
      if (env.name && env.name.toLowerCase() !== displayName.toLowerCase()) {
        envMap.set(env.name, env);
        envMap.set(env.name.toLowerCase(), env);
        envNameMap.set(env.name.toLowerCase(), displayName);
      }
    }

    // Build bindings map by environment
    for (const binding of bindings) {
      const envName =
        envNameMap.get(binding.environment.toLowerCase()) ||
        binding.environment;
      bindingsByEnv.set(envName, binding);
    }

    // Build project-binding map by environment. `null` (fetch failed) means
    // "unknown → treat every env as project-deployed" so we never block on a
    // transient error; a non-null (possibly empty) list means an env with no
    // entry is genuinely not project-deployed.
    const projectBindingsByEnv =
      projectBindings === null
        ? null
        : (() => {
            const map = new Map<string, NewProjectReleaseBinding>();
            for (const pb of projectBindings) {
              const envRef = pb.spec?.environment;
              if (!envRef) continue;
              const envName = envNameMap.get(envRef.toLowerCase()) || envRef;
              map.set(envName, pb);
            }
            return map;
          })();
    const projectDeploymentStatusFor = (
      envName: string,
    ): ProjectDeploymentStatus =>
      projectBindingsByEnv === null
        ? 'ready'
        : deriveProjectDeploymentStatus(projectBindingsByEnv.get(envName));

    // A resolved pipeline with no promotion paths defines no deployable
    // environments — return an empty list
    if (
      !deploymentPipeline ||
      !deploymentPipeline.promotionPaths ||
      deploymentPipeline.promotionPaths.length === 0
    ) {
      this.logger.debug(
        'Deployment pipeline defines no environments, returning empty list',
      );
      return [];
    }

    // Build promotion map from pipeline data (normalized to actual env names)
    // Multiple promotion paths from the same source are merged into a single targets array
    const promotionMap = new Map<string, any[]>();
    for (const path of deploymentPipeline.promotionPaths) {
      const sourceRef = getSourceEnvName(path.sourceEnvironmentRef);
      const sourceEnv = envNameMap.get(sourceRef.toLowerCase()) || sourceRef;
      const targets = path.targetEnvironmentRefs.map((ref: any) => ({
        ...ref,
        name: envNameMap.get(ref.name.toLowerCase()) || ref.name,
        resourceName: ref.name,
      }));
      const existing = promotionMap.get(sourceEnv);
      if (existing) {
        existing.push(...targets);
      } else {
        promotionMap.set(sourceEnv, targets);
      }
    }

    // Determine environment order based on pipeline
    const orderedEnvNames = this.getEnvironmentOrder(
      deploymentPipeline.promotionPaths,
      envNameMap,
    );

    // Transform environments in pipeline order
    const orderedEnvironments: Environment[] = [];
    const processedEnvs = new Set<string>();

    for (const envName of orderedEnvNames) {
      const envData = envMap.get(envName);
      if (envData && !processedEnvs.has(envName)) {
        processedEnvs.add(envName);
        const binding = bindingsByEnv.get(envName);
        const promotionTargets = promotionMap.get(envName);

        const transformedEnv = this.createEnvironmentFromBinding(
          envData,
          binding,
          promotionTargets,
          projectDeploymentStatusFor(envName),
        );

        orderedEnvironments.push(transformedEnv);
      }
    }

    return orderedEnvironments;
  }

  private createEnvironmentFromBinding(
    envData: ModelsEnvironment,
    binding: ReleaseBindingResponse | undefined,
    promotionTargets: any[] | undefined,
    projectDeploymentStatus: ProjectDeploymentStatus,
  ): Environment {
    const envName = envData.displayName || envData.name;
    const envResourceName = envData.name; // Actual Kubernetes resource name

    // For now, ReleaseBinding doesn't provide detailed status, endpoints, or image info
    // Those would need to come from querying the actual deployed resources
    const endpoints: EndpointInfo[] = [];
    let image: string | undefined;
    let deploymentStatus: 'Ready' | 'NotReady' | 'Failed' | undefined;
    let lastDeployed: string | undefined;
    let releaseName: string | undefined;

    if (binding) {
      deploymentStatus = binding.status as
        | 'Ready'
        | 'NotReady'
        | 'Failed'
        | undefined;
      lastDeployed = binding.lastSpecUpdateTime ?? binding.createdAt;
      releaseName = binding.releaseName;

      if (binding.endpoints && binding.endpoints.length > 0) {
        endpoints.push(...binding.endpoints);
      }
    }

    const transformedEnv: Environment = {
      uid: envData.uid,
      name: envName,
      resourceName: envResourceName,
      bindingName: binding?.name,
      projectDeploymentStatus,
      hasComponentTypeOverrides:
        binding?.componentTypeEnvironmentConfigs &&
        Object.keys(binding.componentTypeEnvironmentConfigs).length > 0,
      dataPlaneRef: envData.dataPlaneRef?.name,
      dataPlaneKind: envData.dataPlaneRef?.kind as
        | 'DataPlane'
        | 'ClusterDataPlane'
        | undefined,
      deployment: {
        status: deploymentStatus,
        statusReason: binding?.statusReason,
        statusMessage: binding?.statusMessage,
        conditions: binding?.conditions,
        lastDeployed,
        image,
        releaseName,
      },
      endpoints,
    };

    // Add promotion targets if they exist
    if (promotionTargets && promotionTargets.length > 0) {
      transformedEnv.promotionTargets = promotionTargets.map((ref: any) => ({
        name: ref.name,
        resourceName: ref.resourceName,
      }));
    }

    return transformedEnv;
  }

  /**
   * Fetches the owning project's ProjectReleaseBindings for the per-env
   * project-deployment status enrichment. Self-contained and fail-open:
   * returns `null` on ANY failure (including a 403 on the bindings resource),
   * which {@link transformEnvironmentDataWithBindings} treats as "project
   * deployed in every env" so the deploy UI never blocks on a transient or
   * authz error.
   */
  private async fetchProjectBindingsForStatus(
    client: ReturnType<typeof createOpenChoreoApiClient>,
    namespaceName: string,
    projectName: string,
  ): Promise<NewProjectReleaseBinding[] | null> {
    try {
      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/projectreleasebindings',
        {
          params: {
            path: { namespaceName },
            query: { project: projectName },
          },
        },
      );
      if (error || !response.ok || !data) {
        this.logger.warn(
          `Project-deployment check: bindings fetch for project "${projectName}" ` +
            `returned status ${response?.status}; treating project as deployed (fail-open).`,
        );
        return null;
      }
      return (((data as any).items ?? []) as NewProjectReleaseBinding[]).filter(
        b => (b as any)?.spec?.owner?.projectName === projectName,
      );
    } catch (e) {
      this.logger.warn(
        `Project-deployment check: failed to fetch bindings for project "${projectName}": ${e}; ` +
          `treating project as deployed (fail-open).`,
      );
      return null;
    }
  }

  private getEnvironmentOrder(
    promotionPaths: any[],
    envNameMap: Map<string, string>,
  ): string[] {
    // Build a proper dependency graph
    const graph = new Map<string, Set<string>>();
    const allEnvs = new Set<string>();

    // Initialize graph and collect all environments
    for (const path of promotionPaths) {
      const sourceRef = getSourceEnvName(path.sourceEnvironmentRef);
      const source = envNameMap.get(sourceRef.toLowerCase()) || sourceRef;
      allEnvs.add(source);

      if (!graph.has(source)) {
        graph.set(source, new Set());
      }

      for (const target of path.targetEnvironmentRefs) {
        const targetName =
          envNameMap.get(target.name.toLowerCase()) || target.name;
        allEnvs.add(targetName);
        graph.get(source)!.add(targetName);
      }
    }

    // Kahn's algorithm for topological sort
    const inDegree = new Map<string, number>();
    const queue: string[] = [];
    const result: string[] = [];

    // Initialize in-degrees
    for (const env of allEnvs) {
      inDegree.set(env, 0);
    }

    // Calculate in-degrees
    for (const [_, targets] of graph) {
      for (const target of targets) {
        inDegree.set(target, (inDegree.get(target) || 0) + 1);
      }
    }

    // Find nodes with no incoming edges
    for (const [env, degree] of inDegree) {
      if (degree === 0) {
        queue.push(env);
      }
    }

    // Process queue
    while (queue.length > 0) {
      const current = queue.shift()!;
      result.push(current);

      const neighbors = graph.get(current) || new Set();
      for (const neighbor of neighbors) {
        const newDegree = (inDegree.get(neighbor) || 0) - 1;
        inDegree.set(neighbor, newDegree);
        if (newDegree === 0) {
          queue.push(neighbor);
        }
      }
    }

    // If we have a specific order preference for environments with same level, apply it
    // This ensures Development -> Staging -> Production order when they're at the same level
    const preferredOrder = ['Development', 'Staging', 'Production'];

    // Group environments by their level in the DAG
    const levels = new Map<string, number>();
    const visited = new Set<string>();

    const calculateLevel = (env: string, level: number = 0): number => {
      if (visited.has(env)) return levels.get(env) || 0;
      visited.add(env);
      levels.set(env, level);

      const neighbors = graph.get(env) || new Set();
      for (const neighbor of neighbors) {
        calculateLevel(neighbor, level + 1);
      }
      return level;
    };

    // Calculate levels for all environments
    for (const env of result) {
      if (!visited.has(env)) {
        calculateLevel(env);
      }
    }

    // Sort by level first, then by preferred order
    result.sort((a, b) => {
      const levelA = levels.get(a) || 0;
      const levelB = levels.get(b) || 0;

      if (levelA !== levelB) {
        return levelA - levelB;
      }

      // Same level, use preferred order
      const indexA = preferredOrder.indexOf(a);
      const indexB = preferredOrder.indexOf(b);

      if (indexA !== -1 && indexB !== -1) {
        return indexA - indexB;
      }

      if (indexA !== -1) return -1;
      if (indexB !== -1) return 1;

      return a.localeCompare(b);
    });

    return result;
  }

  /**
   * Finds the ReleaseBinding of a component's release line, the main line
   * without one, in an environment by its owner rather than its name.
   */
  private async findReleaseBinding(
    client: ReturnType<typeof createOpenChoreoApiClient>,
    request: {
      namespaceName: string;
      componentName: string;
      environment: string;
      releaseLine?: string;
    },
  ): Promise<NewReleaseBinding | undefined> {
    const items = await fetchAllPages(cursor =>
      client
        .GET('/api/v1/namespaces/{namespaceName}/releasebindings', {
          params: {
            path: { namespaceName: request.namespaceName },
            query: { component: request.componentName, limit: 100, cursor },
          },
        })
        .then(res => {
          assertApiResponse(res, 'fetch release bindings');
          return res.data;
        }),
    );
    const matches = items.filter(
      binding =>
        binding.spec?.owner?.componentName === request.componentName &&
        binding.spec?.environment === request.environment &&
        isSameReleaseLine(
          binding.spec?.owner?.releaseLine,
          request.releaseLine,
        ),
    );
    if (matches.length > 1) {
      throw new ConflictError(
        `Found ${matches.length} release bindings of ${describeOwner(
          request.componentName,
          request.releaseLine,
        )} in environment ${request.environment}: ${matches
          .map(binding => binding.metadata.name)
          .join(', ')}`,
      );
    }
    return matches[0];
  }

  /**
   * Deletes a ReleaseBinding from an environment (unpromote).
   * Uses the OpenChoreo API DELETE endpoint to remove the ReleaseBinding resource.
   *
   * @param {Object} request - The delete request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace owning the project
   * @param {string} request.environment - Environment to unpromote from
   * @returns {Promise<Environment[]>} Array of environments with updated deployment information
   * @throws {Error} When there's an error deleting the binding
   */
  async deleteReleaseBinding(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      environment: string;
    },
    token?: string,
    /**
     * Runs once the binding is known to exist, before it's deleted: the
     * component's Endpoints are taken out here, so a request for a binding
     * that isn't there changes nothing.
     */
    beforeDelete?: () => Promise<void>,
  ): Promise<Environment[]> {
    const startTime = Date.now();
    try {
      this.logger.info(
        `Deleting release binding for component: ${request.componentName} from environment: ${request.environment}`,
      );

      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const binding = await this.findReleaseBinding(client, request);
      if (!binding) {
        throw new NotFoundError(
          `No release binding of ${describeOwner(
            request.componentName,
            request.releaseLine,
          )} in environment ${request.environment}`,
        );
      }
      await beforeDelete?.();

      const { error, response } = await client.DELETE(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: binding.metadata.name,
            },
          },
        },
      );

      assertApiResponse(
        { data: undefined, error, response },
        'delete release binding',
      );

      this.logger.debug(
        `Release binding deleted successfully for ${request.componentName} from ${request.environment}`,
      );

      // Fetch fresh environment data to return updated information
      const refreshedEnvironments = await this.fetchDeploymentInfo(
        {
          componentName: request.componentName,
          projectName: request.projectName,
          namespaceName: request.namespaceName,
          releaseLine: request.releaseLine,
        },
        token,
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Component unpromote completed for ${request.componentName}: Total: ${totalTime}ms`,
      );

      return refreshedEnvironments;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error deleting release binding for component ${request.componentName} from ${request.environment} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Updates a component binding's release state (Active, Suspend, or Undeploy).
   * Uses the OpenChoreo API client to update the binding and returns updated environment data.
   *
   * @param {Object} request - The update request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace owning the project
   * @param {string} request.bindingName - Name of the binding to update
   * @param {'Active' | 'Suspend' | 'Undeploy'} request.releaseState - The new release state
   * @returns {Promise<Environment[]>} Array of environments with updated deployment information
   * @throws {Error} When there's an error updating the binding
   */
  async updateComponentBinding(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      bindingName: string;
      releaseState: 'Active' | 'Suspend' | 'Undeploy';
    },
    token?: string,
  ): Promise<Environment[]> {
    const startTime = Date.now();
    try {
      this.logger.info(
        `Starting binding update for component: ${request.componentName}, binding: ${request.bindingName}, new state: ${request.releaseState}`,
      );

      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      // New API uses PUT (full update): GET existing, modify state, PUT back
      const {
        data: existing,
        error: getError,
        response: getResponse,
      } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: request.bindingName,
            },
          },
        },
      );

      assertApiResponse(
        { data: existing, error: getError, response: getResponse },
        'fetch binding for update',
      );

      // Map legacy releaseState to new API state field
      const stateMap: Record<string, 'Active' | 'Undeploy'> = {
        Active: 'Active',
        Suspend: 'Undeploy',
        Undeploy: 'Undeploy',
      };

      const updated = {
        ...existing!,
        spec: {
          ...existing!.spec!,
          state: stateMap[request.releaseState] ?? 'Active',
        },
      };

      const { error, response } = await client.PUT(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: request.bindingName,
            },
          },
          body: updated,
        },
      );

      assertApiResponse({ data: undefined, error, response }, 'update binding');

      this.logger.debug(
        `Binding update completed successfully for ${request.bindingName}.`,
      );

      // Fetch fresh environment data to return updated information
      const refreshedEnvironments = await this.fetchDeploymentInfo(
        {
          componentName: request.componentName,
          projectName: request.projectName,
          namespaceName: request.namespaceName,
          releaseLine: request.releaseLine,
        },
        token,
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Component binding update completed for ${request.componentName}: Total: ${totalTime}ms`,
      );

      return refreshedEnvironments;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error updating binding ${request.bindingName} for component ${request.componentName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Triggers a rolling restart of the workloads owned by a ReleaseBinding
   * by stamping `openchoreo.dev/restartedAt` on the binding's metadata.
   * The controller (openchoreo#3301) propagates the annotation into the
   * dataplane Deployment's pod template, which rolls the pods the same
   * way `kubectl rollout restart deployment` would.
   *
   * Implementation: GET the binding, set the annotation to the current
   * ISO timestamp (always overwrite — any change in value, or the first
   * appearance, is enough to trigger a fresh rollout), PUT it back.
   *
   * @param {Object} request - The rollout-restart request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace owning the project
   * @param {string} request.bindingName - Name of the binding to restart
   * @returns {Promise<Environment[]>} Array of environments with updated deployment information
   * @throws {Error} When the binding cannot be fetched or updated
   */
  async rolloutRestartReleaseBinding(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      bindingName: string;
    },
    token?: string,
  ): Promise<Environment[]> {
    const startTime = Date.now();
    try {
      this.logger.info(
        `Triggering rollout restart for component: ${request.componentName}, binding: ${request.bindingName}`,
      );

      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const {
        data: existing,
        error: getError,
        response: getResponse,
      } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: request.bindingName,
            },
          },
        },
      );

      assertApiResponse(
        { data: existing, error: getError, response: getResponse },
        'fetch binding for rollout restart',
      );

      const restartedAt = new Date().toISOString();
      const updated = {
        ...existing!,
        metadata: {
          ...existing!.metadata,
          annotations: {
            ...(existing!.metadata.annotations ?? {}),
            'openchoreo.dev/restartedAt': restartedAt,
          },
        },
      };

      const { error, response } = await client.PUT(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: request.bindingName,
            },
          },
          body: updated,
        },
      );

      assertApiResponse(
        { data: undefined, error, response },
        'rollout restart binding',
      );

      this.logger.debug(
        `Rollout restart triggered successfully for ${request.bindingName} at ${restartedAt}.`,
      );

      const refreshedEnvironments = await this.fetchDeploymentInfo(
        {
          componentName: request.componentName,
          projectName: request.projectName,
          namespaceName: request.namespaceName,
          releaseLine: request.releaseLine,
        },
        token,
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Rollout restart completed for ${request.componentName}: Total: ${totalTime}ms`,
      );

      return refreshedEnvironments;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error triggering rollout restart for binding ${request.bindingName} on component ${request.componentName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Creates a ComponentRelease with an optional release name.
   * If no release name is provided, the backend auto-generates one.
   *
   * @param {Object} request - The create release request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace
   * @param {string} [request.releaseName] - Optional release name (auto-generated if omitted)
   * @returns {Promise<any>} Response from the OpenChoreo API
   */
  async createComponentRelease(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      releaseName?: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Creating component release for ${request.componentName} in namespace: ${request.namespaceName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.POST(
        '/api/v1/namespaces/{namespaceName}/components/{componentName}/generate-release',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              componentName: request.componentName,
            },
          },
          body: {
            releaseName: request.releaseName,
            ...(request.releaseLine
              ? { releaseLine: request.releaseLine }
              : {}),
          },
        },
      );

      assertApiResponse({ data, error, response }, 'create component release');

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Component release created for ${request.componentName}: Total: ${totalTime}ms`,
      );

      const releaseName = (data as any).metadata?.name;
      if (!releaseName) {
        return {
          success: false,
          error:
            'Component release was created but no release name was returned in the response',
        };
      }

      return {
        success: true,
        data: {
          name: releaseName,
        },
      };
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error creating component release for ${request.componentName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Deploys a ComponentRelease to the lowest environment in the deployment pipeline.
   *
   * @param {Object} request - The deploy request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace
   * @param {string} request.releaseName - Name of the release to deploy
   * @returns {Promise<Environment[]>} Updated environment information
   */
  async deployRelease(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      releaseName: string;
    },
    token?: string,
  ): Promise<Environment[]> {
    const startTime = Date.now();
    this.logger.debug(
      `Deploying release ${request.releaseName} for component ${request.componentName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      this.logger.debug(
        `Deploy release request: namespace=${request.namespaceName}, component=${request.componentName}, release=${request.releaseName}`,
      );

      const { error, response } = await (client as any).POST(
        '/api/v1/namespaces/{namespaceName}/components/{componentName}/deploy',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              componentName: request.componentName,
            },
          },
          body: {
            releaseName: request.releaseName,
          },
        },
      );

      assertApiResponse({ data: undefined, error, response }, 'deploy release');

      // Fetch fresh environment data to return updated information
      const refreshedEnvironments = await this.fetchDeploymentInfo(
        {
          componentName: request.componentName,
          projectName: request.projectName,
          namespaceName: request.namespaceName,
          releaseLine: request.releaseLine,
        },
        token,
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Release deployment completed for ${request.componentName}: Total: ${totalTime}ms`,
      );

      return refreshedEnvironments;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error deploying release ${request.releaseName} for component ${request.componentName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Fetches the JSON schema for environment overrides for a specific component release.
   * This schema defines what override fields are available based on the ComponentType.
   *
   * @param {Object} request - The request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace
   * @param {string} request.releaseName - Name of the release to get schema for
   * @returns {Promise<any>} JSON Schema for the release's override configuration
   */
  async fetchComponentReleaseSchema(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching component release schema for ${request.releaseName}`,
    );

    try {
      // Backend doesn't have a dedicated component release schema endpoint
      // Use the component schema endpoint instead
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/components/{componentName}/schema',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              componentName: request.componentName,
            },
          },
        },
      );

      assertApiResponse(
        { data, error, response },
        'fetch component release schema',
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Component release schema fetched for ${request.releaseName}: Total: ${totalTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching component release schema for ${request.releaseName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Fetches a specific component release by name.
   *
   * @param {Object} request - The request parameters
   * @param {string} request.namespaceName - Name of the namespace
   * @param {string} request.releaseName - Name of the component release
   * @returns {Promise<any>} Component release details including frozen workload spec
   */
  async fetchComponentRelease(
    request: {
      namespaceName: string;
      releaseName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(`Fetching component release ${request.releaseName}`);

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/componentreleases/{componentReleaseName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              componentReleaseName: request.releaseName,
            },
          },
        },
      );

      assertApiResponse({ data, error, response }, 'fetch component release');

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Component release fetched for ${request.releaseName}: Total: ${totalTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching component release ${request.releaseName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Fetches the release bindings of a component's release line, its main
   * line when none is given, or of every line with `allReleaseLines`.
   *
   * @param {Object} request - The request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace
   * @returns {Promise<any>} List of release bindings
   */
  async fetchReleaseBindings(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      allReleaseLines?: boolean;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching release bindings for component ${request.componentName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const items = await fetchAllPages(cursor =>
        client
          .GET('/api/v1/namespaces/{namespaceName}/releasebindings', {
            params: {
              path: { namespaceName: request.namespaceName },
              query: { component: request.componentName, limit: 100, cursor },
            },
          })
          .then(res => {
            assertApiResponse(res, 'fetch release bindings');
            return res.data;
          }),
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Release bindings fetched for ${request.componentName}: Total: ${totalTime}ms`,
      );

      return {
        items: request.allReleaseLines
          ? items
          : items.filter(binding =>
              isSameReleaseLine(
                binding.spec?.owner?.releaseLine,
                request.releaseLine,
              ),
            ),
      };
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Failed to fetch release bindings for ${request.componentName}: ${
          error instanceof Error ? error.message : String(error)
        } (${totalTime}ms)`,
      );
      throw error;
    }
  }

  /**
   * Fetches ResourceReleaseBindings for a given Resource (by name) within a
   * project. The openchoreo-api endpoint filters by resource name; project
   * scoping is applied here so bindings owned by other projects that happen
   * to share the resource name in the same namespace are not returned.
   */
  async fetchResourceReleaseBindings(
    request: {
      resourceName: string;
      projectName: string;
      namespaceName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching resource release bindings for resource ${request.resourceName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/resourcereleasebindings',
        {
          params: {
            path: { namespaceName: request.namespaceName },
            query: { resource: request.resourceName },
          },
        },
      );

      assertApiResponse(
        { data, error, response },
        'fetch resource release bindings',
      );

      const filtered = {
        ...(data as any),
        items: ((data as any)?.items ?? []).filter(
          (b: any) => b?.spec?.owner?.projectName === request.projectName,
        ),
      };

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Resource release bindings fetched for ${request.resourceName}: Total: ${totalTime}ms`,
      );

      return filtered;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Failed to fetch resource release bindings for ${
          request.resourceName
        }: ${
          error instanceof Error ? error.message : String(error)
        } (${totalTime}ms)`,
      );
      throw error;
    }
  }

  /**
   * Fetches per-environment runtime view for a Resource. Joins environments,
   * the project's deployment pipeline, ResourceReleaseBindings owned by the
   * project, and the Resource's status.latestRelease. Returns one entry per
   * pipeline environment, including environments where no binding exists yet
   * (so a Deploy affordance can render against them).
   *
   * Mirrors the shape of fetchDeploymentInfo but built around the Resource
   * lifecycle (ResourceReleaseBinding instead of ReleaseBinding, no endpoints
   * or images, outputs in place of deployment-status detail).
   */
  async fetchResourceEnvironmentInfo(
    request: {
      resourceName: string;
      projectName: string;
      namespaceName: string;
    },
    token?: string,
  ): Promise<ResourceEnvironment[]> {
    const startTime = Date.now();
    try {
      this.logger.debug(
        `Starting resource environment fetch for: ${request.resourceName}`,
      );

      const createTimedPromise = <T>(promise: Promise<T>, name: string) => {
        const start = Date.now();
        return promise
          .then(result => ({
            type: name,
            result,
            duration: Date.now() - start,
          }))
          .catch(error => {
            if (
              error.name === 'NotAllowedError' ||
              error.name === 'AuthenticationError'
            ) {
              throw error;
            }
            const duration = Date.now() - start;
            if (name === 'bindings') {
              this.logger.warn(
                `Failed to fetch resource bindings for ${request.resourceName}: ${error}`,
              );
              return { type: name, result: [] as any, duration };
            } else if (name === 'pipeline') {
              this.logger.warn(
                `No deployment pipeline found for project ${request.projectName}, using default ordering`,
              );
              return { type: name, result: null as any, duration };
            } else if (name === 'resource') {
              this.logger.warn(
                `Failed to fetch resource ${request.resourceName}: ${error}`,
              );
              return { type: name, result: null as any, duration };
            }
            throw error;
          });
      };

      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const environmentsPromise = createTimedPromise(
        fetchAllPages(cursor =>
          client
            .GET('/api/v1/namespaces/{namespaceName}/environments', {
              params: {
                path: { namespaceName: request.namespaceName },
                query: { limit: 100, cursor },
              },
            })
            .then(res => {
              assertApiResponse(res, 'fetch environments');
              return res.data;
            }),
        ),
        'environments',
      );

      const bindingsPromise = createTimedPromise(
        (async () => {
          const { data, error, response } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/resourcereleasebindings',
            {
              params: {
                path: { namespaceName: request.namespaceName },
                query: { resource: request.resourceName },
              },
            },
          );
          assertApiResponse(
            { data, error, response },
            'fetch resource release bindings',
          );
          // openchoreo-api filters by resource name only; restrict to bindings
          // owned by this project so two projects with the same resource name
          // in the same namespace don't bleed into each other.
          const items = (data?.items ?? []).filter(
            (b: NewResourceReleaseBinding) =>
              b.spec?.owner?.projectName === request.projectName,
          );
          return items;
        })(),
        'bindings',
      );

      const pipelinePromise = createTimedPromise(
        (async () => {
          const {
            data: project,
            error: projectError,
            response: projectResponse,
          } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/projects/{projectName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  projectName: request.projectName,
                },
              },
            },
          );
          assertPipelineFetchAllowed(
            {
              data: project,
              error: projectError,
              response: projectResponse,
            },
            'fetch project',
          );
          if (
            projectError ||
            !projectResponse.ok ||
            !project?.spec?.deploymentPipelineRef?.name
          ) {
            return null;
          }

          const pipelineName = project.spec.deploymentPipelineRef.name;
          const { data, error, response } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/deploymentpipelines/{deploymentPipelineName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  deploymentPipelineName: pipelineName,
                },
              },
            },
          );
          assertPipelineFetchAllowed(
            { data, error, response },
            'fetch deployment pipeline',
          );
          if (error || !response.ok) {
            return null;
          }
          return transformDeploymentPipeline(data!);
        })(),
        'pipeline',
      );

      const resourcePromise = createTimedPromise(
        (async () => {
          const { data, error, response } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/resources/{resourceName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  resourceName: request.resourceName,
                },
              },
            },
          );
          if (error || !response.ok) {
            return null;
          }
          return data as NewResource;
        })(),
        'resource',
      );

      const [
        environmentsResult,
        bindingsResult,
        pipelineResult,
        resourceResult,
      ] = await Promise.all([
        environmentsPromise,
        bindingsPromise,
        pipelinePromise,
        resourcePromise,
      ]);

      this.logger.debug(
        `Resource env-info API timings - Environments: ${environmentsResult.duration}ms, ` +
          `Bindings: ${bindingsResult.duration}ms, ` +
          `Pipeline: ${pipelineResult.duration}ms, ` +
          `Resource: ${resourceResult.duration}ms`,
      );

      const newEnvironments = environmentsResult.result;
      const bindings =
        (bindingsResult.result as NewResourceReleaseBinding[]) ?? [];
      const deploymentPipeline = pipelineResult.result;
      const resource = resourceResult.result as NewResource | null;

      if (!newEnvironments || newEnvironments.length === 0) {
        this.logger.warn('No environments found in API response');
        return [];
      }

      if (!deploymentPipeline) {
        throw new PipelineUnavailableError(
          `The deployment pipeline for project "${request.projectName}" could not be loaded. It may be missing or misconfigured.`,
        );
      }

      const environments = newEnvironments.map(transformEnvironment);
      const latestRelease = resource?.status?.latestRelease?.name;

      // Resolve the (Cluster)ResourceType default retainPolicy so the
      // BFF can surface the effective policy per env (binding override
      // → ResourceType default → built-in Delete). Soft-fails: a fetch
      // error just falls back to the built-in default downstream.
      const resourceTypeRetainPolicyDefault =
        await this.fetchResourceTypeRetainPolicyDefault(
          client,
          resource,
          request.namespaceName,
        );

      const result = this.transformResourceEnvironmentData(
        environments,
        bindings,
        deploymentPipeline,
        latestRelease,
        resourceTypeRetainPolicyDefault,
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Resource env-info completed for ${request.resourceName}: Total: ${totalTime}ms`,
      );

      return result;
    } catch (error: unknown) {
      if (
        error instanceof PipelineUnavailableError ||
        (error instanceof Error &&
          (error.name === 'NotAllowedError' ||
            error.name === 'AuthenticationError'))
      ) {
        throw error;
      }
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching resource environment info for ${request.resourceName} (${totalTime}ms):`,
        error as Error,
      );
      return [];
    }
  }

  private transformResourceEnvironmentData(
    environmentData: ModelsEnvironment[],
    bindings: NewResourceReleaseBinding[],
    deploymentPipeline: any | null,
    latestRelease: string | undefined,
    resourceTypeRetainPolicyDefault: 'Delete' | 'Retain' | undefined,
  ): ResourceEnvironment[] {
    const envMap = new Map<string, ModelsEnvironment>();
    const envNameMap = new Map<string, string>();
    const bindingsByEnv = new Map<string, NewResourceReleaseBinding>();

    for (const env of environmentData) {
      const displayName = env.displayName || env.name;
      envMap.set(displayName, env);
      envMap.set(displayName.toLowerCase(), env);
      envNameMap.set(displayName.toLowerCase(), displayName);
      if (env.name && env.name.toLowerCase() !== displayName.toLowerCase()) {
        envMap.set(env.name, env);
        envMap.set(env.name.toLowerCase(), env);
        envNameMap.set(env.name.toLowerCase(), displayName);
      }
    }

    for (const binding of bindings) {
      const envKey = binding.spec?.environment;
      if (!envKey) continue;
      const envName = envNameMap.get(envKey.toLowerCase()) || envKey;
      bindingsByEnv.set(envName, binding);
    }

    // A resolved pipeline with no promotion paths defines no deployable
    // environments — return an empty list
    if (
      !deploymentPipeline ||
      !deploymentPipeline.promotionPaths ||
      deploymentPipeline.promotionPaths.length === 0
    ) {
      this.logger.debug(
        'Deployment pipeline defines no environments for resource, returning empty list',
      );
      return [];
    }

    const promotionMap = new Map<string, any[]>();
    for (const path of deploymentPipeline.promotionPaths) {
      const sourceRef = getSourceEnvName(path.sourceEnvironmentRef);
      const sourceEnv = envNameMap.get(sourceRef.toLowerCase()) || sourceRef;
      const targets = path.targetEnvironmentRefs.map((ref: any) => ({
        ...ref,
        name: envNameMap.get(ref.name.toLowerCase()) || ref.name,
        resourceName: ref.name,
      }));
      const existing = promotionMap.get(sourceEnv);
      if (existing) {
        existing.push(...targets);
      } else {
        promotionMap.set(sourceEnv, targets);
      }
    }

    const orderedEnvNames = this.getEnvironmentOrder(
      deploymentPipeline.promotionPaths,
      envNameMap,
    );

    const ordered: ResourceEnvironment[] = [];
    const processed = new Set<string>();

    for (const envName of orderedEnvNames) {
      const envData = envMap.get(envName);
      if (envData && !processed.has(envName)) {
        processed.add(envName);
        const binding = bindingsByEnv.get(envName);
        const promotionTargets = promotionMap.get(envName);
        ordered.push(
          this.createResourceEnvironment(
            envData,
            binding,
            promotionTargets,
            latestRelease,
            resourceTypeRetainPolicyDefault,
          ),
        );
      }
    }

    // Append any environments referenced by bindings but not in the pipeline
    // so the UI surfaces drift instead of silently hiding them.
    for (const [envName, binding] of bindingsByEnv.entries()) {
      if (!processed.has(envName)) {
        const envData = envMap.get(envName);
        if (envData) {
          processed.add(envName);
          ordered.push(
            this.createResourceEnvironment(
              envData,
              binding,
              undefined,
              latestRelease,
              resourceTypeRetainPolicyDefault,
            ),
          );
        }
      }
    }

    return ordered;
  }

  /**
   * Creates or updates a ResourceReleaseBinding for deploy/promote actions.
   * GET → PUT when the binding already exists; GET 404 → POST a new binding.
   *
   * The BFF accepts `releaseName` for naming symmetry with the Component-side
   * `/update-release-binding` route, but writes it to `spec.resourceRelease`
   * because that is the field the Resource binding schema uses. Resource
   * bindings have no `spec.state` field (unlike Component), so it is not set.
   */
  async updateResourceReleaseBinding(
    request: {
      resourceName: string;
      projectName: string;
      namespaceName: string;
      environment: string;
      releaseName: string;
      retainPolicy?: 'Delete' | 'Retain';
      resourceTypeEnvironmentConfigs?: any;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Updating resource release binding for ${request.resourceName} in ${request.environment}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const bindingName = `${request.resourceName}-${request.environment}`;

      const {
        data: existing,
        error: getError,
        response: getResponse,
      } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/resourcereleasebindings/{resourceReleaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              resourceReleaseBindingName: bindingName,
            },
          },
        },
      );

      if (getResponse.ok && existing) {
        const updated = {
          ...existing,
          spec: {
            ...existing.spec!,
            resourceRelease: request.releaseName,
            ...(request.retainPolicy !== undefined
              ? { retainPolicy: request.retainPolicy }
              : {}),
            ...(request.resourceTypeEnvironmentConfigs !== undefined
              ? {
                  resourceTypeEnvironmentConfigs:
                    request.resourceTypeEnvironmentConfigs,
                }
              : {}),
          },
        };

        const { data, error, response } = await client.PUT(
          '/api/v1/namespaces/{namespaceName}/resourcereleasebindings/{resourceReleaseBindingName}',
          {
            params: {
              path: {
                namespaceName: request.namespaceName,
                resourceReleaseBindingName: bindingName,
              },
            },
            body: updated,
          },
        );

        assertApiResponse(
          { data, error, response },
          'update resource release binding',
        );

        const totalTime = Date.now() - startTime;
        this.logger.debug(
          `Resource release binding updated for ${request.resourceName} in ${request.environment}: Total: ${totalTime}ms`,
        );

        return data;
      }

      if (getResponse.status !== 404) {
        const errorDetail = getError ? JSON.stringify(getError) : '';
        throw new Error(
          `Failed to fetch resource release binding ${bindingName}: ${
            getResponse.status
          } ${getResponse.statusText}${errorDetail ? ` ${errorDetail}` : ''}`,
        );
      }

      const newBinding = {
        metadata: {
          name: bindingName,
          namespace: request.namespaceName,
        },
        spec: {
          owner: {
            projectName: request.projectName,
            resourceName: request.resourceName,
          },
          environment: request.environment,
          resourceRelease: request.releaseName,
          ...(request.retainPolicy !== undefined
            ? { retainPolicy: request.retainPolicy }
            : {}),
          ...(request.resourceTypeEnvironmentConfigs !== undefined
            ? {
                resourceTypeEnvironmentConfigs:
                  request.resourceTypeEnvironmentConfigs,
              }
            : {}),
        },
      };

      const {
        data: createData,
        error: createError,
        response: createResponse,
      } = await client.POST(
        '/api/v1/namespaces/{namespaceName}/resourcereleasebindings',
        {
          params: {
            path: { namespaceName: request.namespaceName },
          },
          body: newBinding,
        },
      );

      // Concurrent create produced a 409 — refetch and return the existing
      // binding so the caller sees a consistent result.
      if (createResponse.status === 409) {
        this.logger.debug(
          `Resource release binding ${bindingName} already exists (409 conflict), fetching existing`,
        );
        const {
          data: conflictExisting,
          error: conflictGetError,
          response: conflictGetResponse,
        } = await client.GET(
          '/api/v1/namespaces/{namespaceName}/resourcereleasebindings/{resourceReleaseBindingName}',
          {
            params: {
              path: {
                namespaceName: request.namespaceName,
                resourceReleaseBindingName: bindingName,
              },
            },
          },
        );
        assertApiResponse(
          {
            data: conflictExisting,
            error: conflictGetError,
            response: conflictGetResponse,
          },
          'fetch resource release binding after 409 conflict',
        );
        return conflictExisting;
      }

      assertApiResponse(
        { data: createData, error: createError, response: createResponse },
        'create resource release binding',
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Resource release binding created for ${request.resourceName} in ${request.environment}: Total: ${totalTime}ms`,
      );

      return createData;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error updating resource release binding for ${request.resourceName} in ${request.environment} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Deletes a ResourceReleaseBinding for a given environment. The Resource
   * controller's PV-style finalizer holds the actual delete when
   * `spec.retainPolicy === 'Retain'`, so the data plane state can survive
   * a UI-driven undeploy until the binding's retain pin is flipped.
   */
  async deleteResourceReleaseBinding(
    request: {
      resourceName: string;
      projectName: string;
      namespaceName: string;
      environment: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    try {
      this.logger.info(
        `Deleting resource release binding for ${request.resourceName} from ${request.environment}`,
      );

      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const bindingName = `${request.resourceName}-${request.environment}`;

      // Pre-flight GET. The openchoreo-api's DELETE can return 204 for
      // names that resolve to no binding on the cluster, which surfaces
      // to the frontend as a green response over a no-op. Verifying
      // existence here turns any caller mistake (wrong case, wrong
      // separator, drift) into a hard 404.
      const { error: getError, response: getResponse } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/resourcereleasebindings/{resourceReleaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              resourceReleaseBindingName: bindingName,
            },
          },
        },
      );

      assertApiResponse(
        { data: undefined, error: getError, response: getResponse },
        `confirm resource release binding ${bindingName} exists before delete`,
      );

      const { error, response } = await client.DELETE(
        '/api/v1/namespaces/{namespaceName}/resourcereleasebindings/{resourceReleaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              resourceReleaseBindingName: bindingName,
            },
          },
        },
      );

      assertApiResponse(
        { data: undefined, error, response },
        'delete resource release binding',
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Resource release binding deleted for ${request.resourceName} from ${request.environment}: Total: ${totalTime}ms`,
      );

      return { success: true };
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error deleting resource release binding for ${request.resourceName} from ${request.environment} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Endpoint release bindings
  // ---------------------------------------------------------------------------

  /**
   * Lists the EndpointReleaseBindings of an Endpoint, restricted to the
   * owning project. The openchoreo-api filters by endpoint name only, so the
   * project check keeps two projects' same-named Endpoints apart.
   */
  private async listEndpointBindings(
    client: OpenChoreoApiClient,
    namespaceName: string,
    endpointName: string,
    projectName: string,
  ): Promise<NewEndpointReleaseBinding[]> {
    const items = await fetchAllPages(cursor =>
      client
        .GET('/api/v1/namespaces/{namespaceName}/endpointreleasebindings', {
          params: {
            path: { namespaceName },
            query: { endpoint: endpointName, limit: 100, cursor },
          },
        })
        .then(res => {
          assertApiResponse(res, 'fetch endpoint release bindings');
          return res.data;
        }),
    );
    return items.filter(b => b.spec?.owner?.projectName === projectName);
  }

  /**
   * Puts the URLs of the component line's own Endpoints over the deploy
   * page's ReleaseBinding URLs; see applyComponentEndpointUrls. Never throws:
   * any failure leaves the ReleaseBinding URLs, which is all a component
   * without Endpoints ever shows.
   */
  private async overlayComponentEndpointUrls(
    client: OpenChoreoApiClient,
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
    },
    environments: Environment[],
  ): Promise<Environment[]> {
    if (environments.length === 0) return environments;
    try {
      const endpoints = await listComponentEndpoints(client, request);
      if (endpoints.length === 0) return environments;
      const withBindings = await Promise.all(
        endpoints.map(async endpoint => ({
          endpoint,
          bindings: await this.listEndpointBindings(
            client,
            request.namespaceName,
            endpoint.metadata.name,
            request.projectName,
          ),
        })),
      );
      return applyComponentEndpointUrls(environments, withBindings, request);
    } catch (error) {
      const forbidden =
        error instanceof Error &&
        (error.name === 'NotAllowedError' ||
          error.name === 'AuthenticationError');
      const message = `Could not read the Endpoints of component ${request.componentName}; showing ReleaseBinding URLs: ${error}`;
      if (forbidden) this.logger.debug(message);
      else this.logger.warn(message);
      return environments;
    }
  }

  /**
   * Finds the binding that pins an Endpoint to one environment. Bindings are
   * looked up by owner and environment rather than by name, because bindings
   * created outside the portal (occ, MCP) need not follow the
   * `<endpoint>-<environment>` convention the portal uses when creating one.
   */
  private async findEndpointBindingForEnv(
    client: OpenChoreoApiClient,
    request: {
      endpointName: string;
      projectName: string;
      namespaceName: string;
      environment: string;
    },
  ): Promise<NewEndpointReleaseBinding | undefined> {
    const bindings = await this.listEndpointBindings(
      client,
      request.namespaceName,
      request.endpointName,
      request.projectName,
    );
    const env = request.environment.toLowerCase();
    return bindings.find(b => b.spec?.environment?.toLowerCase() === env);
  }

  /**
   * Fetches the per-environment view of an Endpoint: one entry per
   * environment in the project's deployment pipeline, joined with the
   * Endpoint's bindings and status.latestRelease. Environments without a
   * binding are included so the UI can offer to deploy there. Mirrors
   * fetchResourceEnvironmentInfo, reporting backend resolution in place of
   * resource outputs.
   */
  async fetchEndpointEnvironmentInfo(
    request: {
      endpointName: string;
      projectName: string;
      namespaceName: string;
    },
    token?: string,
  ): Promise<EndpointEnvironment[]> {
    const client = createOpenChoreoApiClient({
      baseUrl: this.baseUrl,
      token,
      logger: this.logger,
    });

    const isAuthError = (error: unknown) =>
      error instanceof Error &&
      (error.name === 'NotAllowedError' ||
        error.name === 'AuthenticationError');

    // Bindings and the Endpoint soft-fail: the view still renders the
    // pipeline when either is unavailable. Environments and the pipeline
    // are required.
    const [environments, bindings, pipeline, endpoint] = await Promise.all([
      fetchAllPages(cursor =>
        client
          .GET('/api/v1/namespaces/{namespaceName}/environments', {
            params: {
              path: { namespaceName: request.namespaceName },
              query: { limit: 100, cursor },
            },
          })
          .then(res => {
            assertApiResponse(res, 'fetch environments');
            return res.data;
          }),
      ),
      this.listEndpointBindings(
        client,
        request.namespaceName,
        request.endpointName,
        request.projectName,
      ).catch(error => {
        if (isAuthError(error)) throw error;
        this.logger.warn(
          `Failed to fetch endpoint bindings for ${request.endpointName}: ${error}`,
        );
        return [] as NewEndpointReleaseBinding[];
      }),
      this.fetchProjectPipeline(
        client,
        request.namespaceName,
        request.projectName,
      ),
      client
        .GET('/api/v1/namespaces/{namespaceName}/endpoints/{endpointName}', {
          params: {
            path: {
              namespaceName: request.namespaceName,
              endpointName: request.endpointName,
            },
          },
        })
        .then(({ data, error, response }) =>
          error || !response.ok ? null : (data as NewEndpoint),
        )
        .catch(error => {
          if (isAuthError(error)) throw error;
          this.logger.warn(
            `Failed to fetch endpoint ${request.endpointName}: ${error}`,
          );
          return null;
        }),
    ]);

    if (environments.length === 0) {
      return [];
    }
    if (!pipeline) {
      throw new PipelineUnavailableError(
        `The deployment pipeline for project "${request.projectName}" could not be loaded. It may be missing or misconfigured.`,
      );
    }

    const latestRelease = endpoint?.status?.latestRelease?.name;
    return this.orderByPipeline(
      environments.map(transformEnvironment),
      bindings,
      pipeline,
      (env, binding, promotionTargets) =>
        this.createEndpointEnvironment(
          env,
          binding,
          promotionTargets,
          latestRelease,
        ),
    );
  }

  /**
   * Resolves the deployment pipeline of a project, or null when the project
   * has none or it cannot be read. Authorization errors propagate.
   */
  private async fetchProjectPipeline(
    client: OpenChoreoApiClient,
    namespaceName: string,
    projectName: string,
  ): Promise<any | null> {
    const {
      data: project,
      error: projectError,
      response: projectResponse,
    } = await client.GET(
      '/api/v1/namespaces/{namespaceName}/projects/{projectName}',
      { params: { path: { namespaceName, projectName } } },
    );
    assertPipelineFetchAllowed(
      { data: project, error: projectError, response: projectResponse },
      'fetch project',
    );
    const pipelineName = project?.spec?.deploymentPipelineRef?.name;
    if (projectError || !projectResponse.ok || !pipelineName) {
      return null;
    }

    const { data, error, response } = await client.GET(
      '/api/v1/namespaces/{namespaceName}/deploymentpipelines/{deploymentPipelineName}',
      {
        params: {
          path: { namespaceName, deploymentPipelineName: pipelineName },
        },
      },
    );
    assertPipelineFetchAllowed(
      { data, error, response },
      'fetch deployment pipeline',
    );
    if (error || !response.ok) {
      return null;
    }
    return transformDeploymentPipeline(data!);
  }

  /**
   * Orders environments by the deployment pipeline and pairs each with the
   * binding pinned to it, building one view entry per environment.
   * Environments a binding references but the pipeline does not are
   * appended, so drift is visible instead of silently hidden.
   */
  private orderByPipeline<B extends { spec?: { environment?: string } }, T>(
    environmentData: ModelsEnvironment[],
    bindings: B[],
    deploymentPipeline: any,
    create: (
      env: ModelsEnvironment,
      binding: B | undefined,
      promotionTargets: any[] | undefined,
    ) => T,
  ): T[] {
    const envMap = new Map<string, ModelsEnvironment>();
    const envNameMap = new Map<string, string>();
    for (const env of environmentData) {
      const displayName = env.displayName || env.name;
      envMap.set(displayName, env);
      envMap.set(displayName.toLowerCase(), env);
      envNameMap.set(displayName.toLowerCase(), displayName);
      if (env.name && env.name.toLowerCase() !== displayName.toLowerCase()) {
        envMap.set(env.name, env);
        envMap.set(env.name.toLowerCase(), env);
        envNameMap.set(env.name.toLowerCase(), displayName);
      }
    }

    const bindingsByEnv = new Map<string, B>();
    for (const binding of bindings) {
      const envKey = binding.spec?.environment;
      if (!envKey) continue;
      bindingsByEnv.set(
        envNameMap.get(envKey.toLowerCase()) || envKey,
        binding,
      );
    }

    const promotionPaths = deploymentPipeline?.promotionPaths ?? [];
    if (promotionPaths.length === 0) {
      return [];
    }

    const promotionMap = new Map<string, any[]>();
    for (const path of promotionPaths) {
      const sourceRef = getSourceEnvName(path.sourceEnvironmentRef);
      const sourceEnv = envNameMap.get(sourceRef.toLowerCase()) || sourceRef;
      const targets = path.targetEnvironmentRefs.map((ref: any) => ({
        ...ref,
        name: envNameMap.get(ref.name.toLowerCase()) || ref.name,
        resourceName: ref.name,
      }));
      promotionMap.set(sourceEnv, [
        ...(promotionMap.get(sourceEnv) ?? []),
        ...targets,
      ]);
    }

    const ordered: T[] = [];
    const processed = new Set<string>();
    for (const envName of this.getEnvironmentOrder(
      promotionPaths,
      envNameMap,
    )) {
      const envData = envMap.get(envName);
      if (envData && !processed.has(envName)) {
        processed.add(envName);
        ordered.push(
          create(
            envData,
            bindingsByEnv.get(envName),
            promotionMap.get(envName),
          ),
        );
      }
    }
    for (const [envName, binding] of bindingsByEnv.entries()) {
      const envData = envMap.get(envName);
      if (envData && !processed.has(envName)) {
        processed.add(envName);
        ordered.push(create(envData, binding, undefined));
      }
    }
    return ordered;
  }

  private createEndpointEnvironment(
    envData: ModelsEnvironment,
    binding: NewEndpointReleaseBinding | undefined,
    promotionTargets: any[] | undefined,
    latestRelease: string | undefined,
  ): EndpointEnvironment {
    const result: EndpointEnvironment = {
      uid: envData.uid,
      name: envData.displayName || envData.name,
      resourceName: envData.name,
      dataPlaneRef: envData.dataPlaneRef?.name,
      dataPlaneKind: envData.dataPlaneRef?.kind as
        | 'DataPlane'
        | 'ClusterDataPlane'
        | undefined,
      latestRelease,
    };

    if (binding) {
      result.bindingName = binding.metadata?.name;
      result.endpointRelease = binding.spec?.endpointRelease;
      result.endpointTypeEnvironmentConfigs = binding.spec
        ?.endpointTypeEnvironmentConfigs as Record<string, unknown> | undefined;
      // The controller stamps lastSpecUpdateTime on every deploy. Ready's
      // transition time doesn't move while the binding stays Ready, so it
      // only stands in for bindings last reconciled by a controller that
      // predates the stamp; creation covers ones not reconciled at all.
      const readyCond = (
        binding.status?.conditions as
          | Array<{ type?: string; lastTransitionTime?: string }>
          | undefined
      )?.find(c => c.type === 'Ready');
      result.lastDeployed =
        binding.status?.lastSpecUpdateTime ??
        readyCond?.lastTransitionTime ??
        binding.metadata?.creationTimestamp;
      const derived = deriveBindingStatusDetailed(binding as any);
      if (derived) {
        result.status = derived.status;
        result.statusReason = derived.reason;
        result.statusMessage = derived.message;
      }
      result.backends = transformResolvedEndpointBackends(binding);
      const urls = toEndpointInvokeURLs(binding.status?.urls);
      if (urls) result.urls = urls;
    }

    if (promotionTargets && promotionTargets.length > 0) {
      result.promotionTargets = promotionTargets.map((ref: any) => ({
        name: ref.name,
        resourceName: ref.resourceName,
      }));
    }

    return result;
  }

  /**
   * Deploys or promotes an Endpoint to an environment: updates the binding
   * pinned to that environment, or creates `<endpoint>-<environment>` when
   * there is none. Only the provided fields change on an existing binding,
   * so saving overrides keeps the pinned release and vice versa. Creating a
   * binding requires a release.
   */
  async updateEndpointReleaseBinding(
    request: {
      endpointName: string;
      projectName: string;
      namespaceName: string;
      environment: string;
      releaseName?: string;
      endpointTypeEnvironmentConfigs?: Record<string, unknown>;
    },
    token?: string,
  ) {
    const client = createOpenChoreoApiClient({
      baseUrl: this.baseUrl,
      token,
      logger: this.logger,
    });

    const specChanges = {
      ...(request.releaseName !== undefined
        ? { endpointRelease: request.releaseName }
        : {}),
      ...(request.endpointTypeEnvironmentConfigs !== undefined
        ? {
            endpointTypeEnvironmentConfigs:
              request.endpointTypeEnvironmentConfigs,
          }
        : {}),
    };
    const applyToExisting = async (existing: NewEndpointReleaseBinding) => {
      const { data, error, response } = await client.PUT(
        '/api/v1/namespaces/{namespaceName}/endpointreleasebindings/{endpointReleaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              endpointReleaseBindingName: existing.metadata!.name!,
            },
          },
          body: {
            ...existing,
            spec: { ...existing.spec!, ...specChanges },
          },
        },
      );
      assertApiResponse(
        { data, error, response },
        'update endpoint release binding',
      );
      return data;
    };

    const existing = await this.findEndpointBindingForEnv(client, request);
    if (existing?.metadata?.name) {
      return applyToExisting(existing);
    }

    // A new binding deploys the Endpoint to the environment, so it needs a
    // release; saving overrides alone must not create an unpinned one.
    if (request.releaseName === undefined) {
      throw new InputError(
        `Endpoint ${request.endpointName} is not deployed to ${request.environment}; a releaseName is required to deploy it there`,
      );
    }

    const bindingName = `${request.endpointName}-${request.environment}`;
    const { data, error, response } = await client.POST(
      '/api/v1/namespaces/{namespaceName}/endpointreleasebindings',
      {
        params: { path: { namespaceName: request.namespaceName } },
        body: {
          metadata: { name: bindingName, namespace: request.namespaceName },
          spec: {
            owner: {
              projectName: request.projectName,
              endpointName: request.endpointName,
            },
            environment: request.environment,
            ...specChanges,
          },
        },
      },
    );
    // A concurrent request created the binding first: apply this request's
    // changes to that binding instead of failing.
    if (response.status === 409) {
      this.logger.debug(
        `Endpoint release binding ${bindingName} already exists (409 conflict), updating it`,
      );
      const created = await this.findEndpointBindingForEnv(client, request);
      if (created?.metadata?.name) {
        return applyToExisting(created);
      }
    }
    assertApiResponse(
      { data, error, response },
      'create endpoint release binding',
    );
    return data;
  }

  /**
   * Undeploys an Endpoint from an environment by deleting the binding pinned
   * to it. Its finalizer removes the rendered routes from the data plane.
   */
  async deleteEndpointReleaseBinding(
    request: {
      endpointName: string;
      projectName: string;
      namespaceName: string;
      environment: string;
    },
    token?: string,
  ) {
    const client = createOpenChoreoApiClient({
      baseUrl: this.baseUrl,
      token,
      logger: this.logger,
    });

    const existing = await this.findEndpointBindingForEnv(client, request);
    if (!existing?.metadata?.name) {
      throw new NotFoundError(
        `Endpoint ${request.endpointName} has no binding in environment ${request.environment}`,
      );
    }

    const { error, response } = await client.DELETE(
      '/api/v1/namespaces/{namespaceName}/endpointreleasebindings/{endpointReleaseBindingName}',
      {
        params: {
          path: {
            namespaceName: request.namespaceName,
            endpointReleaseBindingName: existing.metadata.name,
          },
        },
      },
    );
    assertApiResponse(
      { data: undefined, error, response },
      'delete endpoint release binding',
    );
    return { success: true };
  }

  /**
   * Fetches per-environment deploy state for a Project. Joins environments,
   * the project's deployment pipeline, ProjectReleaseBindings owned by the
   * project, and the Project's status.latestRelease. Returns one entry per
   * pipeline environment, including environments where no binding exists yet
   * (so a Deploy/Promote affordance can render against them).
   *
   * Built around the Project lifecycle: a ProjectReleaseBinding pins an
   * environment to a ProjectRelease (spec.projectRelease) and carries the
   * per-environment overrides (spec.environmentConfigs). Mirrors the join in
   * fetchResourceEnvironmentInfo, without resource outputs or retain policy.
   */
  async fetchProjectEnvironmentInfo(
    request: {
      projectName: string;
      namespaceName: string;
    },
    token?: string,
  ): Promise<ProjectEnvironment[]> {
    const startTime = Date.now();
    try {
      this.logger.debug(
        `Starting project environment fetch for: ${request.projectName}`,
      );

      const createTimedPromise = <T>(promise: Promise<T>, name: string) => {
        const start = Date.now();
        return promise
          .then(result => ({
            type: name,
            result,
            duration: Date.now() - start,
          }))
          .catch(error => {
            if (
              error.name === 'NotAllowedError' ||
              error.name === 'AuthenticationError'
            ) {
              throw error;
            }
            const duration = Date.now() - start;
            if (name === 'bindings') {
              this.logger.warn(
                `Failed to fetch project bindings for ${request.projectName}: ${error}`,
              );
              return { type: name, result: [] as any, duration };
            } else if (name === 'pipeline') {
              this.logger.warn(
                `No deployment pipeline found for project ${request.projectName}, using default ordering`,
              );
              return { type: name, result: null as any, duration };
            } else if (name === 'project') {
              this.logger.warn(
                `Failed to fetch project ${request.projectName}: ${error}`,
              );
              return { type: name, result: null as any, duration };
            }
            throw error;
          });
      };

      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const environmentsPromise = createTimedPromise(
        fetchAllPages(cursor =>
          client
            .GET('/api/v1/namespaces/{namespaceName}/environments', {
              params: {
                path: { namespaceName: request.namespaceName },
                query: { limit: 100, cursor },
              },
            })
            .then(res => {
              assertApiResponse(res, 'fetch environments');
              return res.data;
            }),
        ),
        'environments',
      );

      const bindingsPromise = createTimedPromise(
        (async () => {
          const { data, error, response } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/projectreleasebindings',
            {
              params: {
                path: { namespaceName: request.namespaceName },
                query: { project: request.projectName },
              },
            },
          );
          assertApiResponse(
            { data, error, response },
            'fetch project release bindings',
          );
          // The list endpoint filters by project name, but guard against an
          // older API that ignores the query param so bindings owned by other
          // projects never bleed into this project's view.
          const items = (data?.items ?? []).filter(
            (b: NewProjectReleaseBinding) =>
              b.spec?.owner?.projectName === request.projectName,
          );
          return items;
        })(),
        'bindings',
      );

      const pipelinePromise = createTimedPromise(
        (async () => {
          const {
            data: project,
            error: projectError,
            response: projectResponse,
          } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/projects/{projectName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  projectName: request.projectName,
                },
              },
            },
          );
          assertPipelineFetchAllowed(
            {
              data: project,
              error: projectError,
              response: projectResponse,
            },
            'fetch project',
          );
          if (
            projectError ||
            !projectResponse.ok ||
            !project?.spec?.deploymentPipelineRef?.name
          ) {
            return null;
          }

          const pipelineName = project.spec.deploymentPipelineRef.name;
          const { data, error, response } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/deploymentpipelines/{deploymentPipelineName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  deploymentPipelineName: pipelineName,
                },
              },
            },
          );
          assertPipelineFetchAllowed(
            { data, error, response },
            'fetch deployment pipeline',
          );
          if (error || !response.ok) {
            return null;
          }
          return transformDeploymentPipeline(data!);
        })(),
        'pipeline',
      );

      const projectPromise = createTimedPromise(
        (async () => {
          const { data, error, response } = await client.GET(
            '/api/v1/namespaces/{namespaceName}/projects/{projectName}',
            {
              params: {
                path: {
                  namespaceName: request.namespaceName,
                  projectName: request.projectName,
                },
              },
            },
          );
          if (error || !response.ok) {
            return null;
          }
          return data as NewProject;
        })(),
        'project',
      );

      const [
        environmentsResult,
        bindingsResult,
        pipelineResult,
        projectResult,
      ] = await Promise.all([
        environmentsPromise,
        bindingsPromise,
        pipelinePromise,
        projectPromise,
      ]);

      this.logger.debug(
        `Project env-info API timings - Environments: ${environmentsResult.duration}ms, ` +
          `Bindings: ${bindingsResult.duration}ms, ` +
          `Pipeline: ${pipelineResult.duration}ms, ` +
          `Project: ${projectResult.duration}ms`,
      );

      const newEnvironments = environmentsResult.result;
      const bindings =
        (bindingsResult.result as NewProjectReleaseBinding[]) ?? [];
      const deploymentPipeline = pipelineResult.result;
      const project = projectResult.result as NewProject | null;

      if (!newEnvironments || newEnvironments.length === 0) {
        this.logger.warn('No environments found in API response');
        return [];
      }

      if (!deploymentPipeline) {
        throw new PipelineUnavailableError(
          `The deployment pipeline for project "${request.projectName}" could not be loaded. It may be missing or misconfigured.`,
        );
      }

      const environments = newEnvironments.map(transformEnvironment);
      const latestRelease = project?.status?.latestRelease?.name;

      const result = this.transformProjectEnvironmentData(
        environments,
        bindings,
        deploymentPipeline,
        latestRelease,
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Project env-info completed for ${request.projectName}: Total: ${totalTime}ms`,
      );

      return result;
    } catch (error: unknown) {
      if (
        error instanceof PipelineUnavailableError ||
        (error instanceof Error &&
          (error.name === 'NotAllowedError' ||
            error.name === 'AuthenticationError'))
      ) {
        throw error;
      }
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching project environment info for ${request.projectName} (${totalTime}ms):`,
        error as Error,
      );
      return [];
    }
  }

  private transformProjectEnvironmentData(
    environmentData: ModelsEnvironment[],
    bindings: NewProjectReleaseBinding[],
    deploymentPipeline: any | null,
    latestRelease: string | undefined,
  ): ProjectEnvironment[] {
    const envMap = new Map<string, ModelsEnvironment>();
    const envNameMap = new Map<string, string>();
    const bindingsByEnv = new Map<string, NewProjectReleaseBinding>();

    for (const env of environmentData) {
      const displayName = env.displayName || env.name;
      envMap.set(displayName, env);
      envMap.set(displayName.toLowerCase(), env);
      envNameMap.set(displayName.toLowerCase(), displayName);
      if (env.name && env.name.toLowerCase() !== displayName.toLowerCase()) {
        envMap.set(env.name, env);
        envMap.set(env.name.toLowerCase(), env);
        envNameMap.set(env.name.toLowerCase(), displayName);
      }
    }

    for (const binding of bindings) {
      const envKey = binding.spec?.environment;
      if (!envKey) continue;
      const envName = envNameMap.get(envKey.toLowerCase()) || envKey;
      bindingsByEnv.set(envName, binding);
    }

    // A resolved pipeline with no promotion paths defines no deployable
    // environments — return an empty list
    if (
      !deploymentPipeline ||
      !deploymentPipeline.promotionPaths ||
      deploymentPipeline.promotionPaths.length === 0
    ) {
      this.logger.debug(
        'Deployment pipeline defines no environments for project, returning empty list',
      );
      return [];
    }

    const promotionMap = new Map<string, any[]>();
    for (const path of deploymentPipeline.promotionPaths) {
      const sourceRef = getSourceEnvName(path.sourceEnvironmentRef);
      const sourceEnv = envNameMap.get(sourceRef.toLowerCase()) || sourceRef;
      const targets = path.targetEnvironmentRefs.map((ref: any) => ({
        ...ref,
        name: envNameMap.get(ref.name.toLowerCase()) || ref.name,
        resourceName: ref.name,
      }));
      const existing = promotionMap.get(sourceEnv);
      if (existing) {
        existing.push(...targets);
      } else {
        promotionMap.set(sourceEnv, targets);
      }
    }

    const orderedEnvNames = this.getEnvironmentOrder(
      deploymentPipeline.promotionPaths,
      envNameMap,
    );

    const ordered: ProjectEnvironment[] = [];
    const processed = new Set<string>();

    for (const envName of orderedEnvNames) {
      const envData = envMap.get(envName);
      if (envData && !processed.has(envName)) {
        processed.add(envName);
        const binding = bindingsByEnv.get(envName);
        const promotionTargets = promotionMap.get(envName);
        ordered.push(
          this.createProjectEnvironment(
            envData,
            binding,
            promotionTargets,
            latestRelease,
          ),
        );
      }
    }

    // Append any environments referenced by bindings but not in the pipeline
    // so the UI surfaces drift instead of silently hiding them.
    for (const [envName, binding] of bindingsByEnv.entries()) {
      if (!processed.has(envName)) {
        const envData = envMap.get(envName);
        if (envData) {
          processed.add(envName);
          ordered.push(
            this.createProjectEnvironment(
              envData,
              binding,
              undefined,
              latestRelease,
            ),
          );
        }
      }
    }

    return ordered;
  }

  private createProjectEnvironment(
    envData: ModelsEnvironment,
    binding: NewProjectReleaseBinding | undefined,
    promotionTargets: any[] | undefined,
    latestRelease: string | undefined,
  ): ProjectEnvironment {
    const envName = envData.displayName || envData.name;
    const envResourceName = envData.name;

    let status: 'Ready' | 'NotReady' | 'Failed' | undefined;
    let statusReason: string | undefined;
    let statusMessage: string | undefined;
    let lastDeployed: string | undefined;
    let projectRelease: string | undefined;
    let bindingName: string | undefined;
    let namespace: string | undefined;

    if (binding) {
      bindingName = binding.metadata?.name;
      projectRelease = binding.spec?.projectRelease;
      namespace = binding.status?.namespace;
      // Use the Ready condition's lastTransitionTime as the deploy timestamp;
      // it flips whenever Synced / NamespaceReady / ResourcesReady transition,
      // so promotes bump it naturally. Falls back to creationTimestamp on
      // bindings the controller has not yet reconciled.
      const readyCond = (
        binding.status?.conditions as
          | Array<{ type?: string; lastTransitionTime?: string }>
          | undefined
      )?.find(c => c.type === 'Ready');
      lastDeployed =
        readyCond?.lastTransitionTime ?? binding.metadata?.creationTimestamp;

      const derived = deriveBindingStatusDetailed(binding as any);
      if (derived) {
        status = derived.status;
        statusReason = derived.reason;
        statusMessage = derived.message;
      }
    }

    const result: ProjectEnvironment = {
      uid: envData.uid,
      name: envName,
      resourceName: envResourceName,
      dataPlaneRef: envData.dataPlaneRef?.name,
      dataPlaneKind: envData.dataPlaneRef?.kind as
        | 'DataPlane'
        | 'ClusterDataPlane'
        | undefined,
      bindingName,
      projectRelease,
      status,
      statusReason,
      statusMessage,
      lastDeployed,
      namespace,
      latestRelease,
    };

    if (promotionTargets && promotionTargets.length > 0) {
      result.promotionTargets = promotionTargets.map((ref: any) => ({
        name: ref.name,
        resourceName: ref.resourceName,
      }));
    }

    return result;
  }

  /**
   * Fetches ProjectReleaseBindings owned by a project. The openchoreo-api
   * endpoint filters by project name; a defensive client-side filter is
   * applied so an older API that ignores the query param does not surface
   * bindings owned by other projects.
   */
  async fetchProjectReleaseBindings(
    request: {
      projectName: string;
      namespaceName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching project release bindings for project ${request.projectName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/projectreleasebindings',
        {
          params: {
            path: { namespaceName: request.namespaceName },
            query: { project: request.projectName },
          },
        },
      );

      assertApiResponse(
        { data, error, response },
        'fetch project release bindings',
      );

      const filtered = {
        ...(data as any),
        items: ((data as any)?.items ?? []).filter(
          (b: any) => b?.spec?.owner?.projectName === request.projectName,
        ),
      };

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Project release bindings fetched for ${request.projectName}: Total: ${totalTime}ms`,
      );

      return filtered;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Failed to fetch project release bindings for ${request.projectName}: ${
          error instanceof Error ? error.message : String(error)
        } (${totalTime}ms)`,
      );
      throw error;
    }
  }

  /**
   * Creates or updates a ProjectReleaseBinding for deploy/promote actions.
   * GET → PUT when the binding already exists; GET 404 → POST a new binding;
   * return-existing on a 409 create conflict.
   *
   * The binding owner carries only `projectName` (no resourceName) and the
   * override field is `environmentConfigs`. spec.owner and spec.environment
   * are immutable on the CRD, so the PUT path preserves them via spread and
   * only advances spec.projectRelease (the promote/deploy pin) and
   * spec.environmentConfigs. Used for both Deploy (pin first env) and Promote
   * (pin next env to the source env's release).
   */
  async updateProjectReleaseBinding(
    request: {
      projectName: string;
      namespaceName: string;
      environment: string;
      releaseName: string;
      environmentConfigs?: any;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Updating project release binding for ${request.projectName} in ${request.environment}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const bindingName = `${request.projectName}-${request.environment}`;

      const {
        data: existing,
        error: getError,
        response: getResponse,
      } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/projectreleasebindings/{projectReleaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              projectReleaseBindingName: bindingName,
            },
          },
        },
      );

      if (getResponse.ok && existing) {
        const updated = {
          ...existing,
          spec: {
            ...existing.spec!,
            projectRelease: request.releaseName,
            ...(request.environmentConfigs !== undefined
              ? { environmentConfigs: request.environmentConfigs }
              : {}),
          },
        };

        const { data, error, response } = await client.PUT(
          '/api/v1/namespaces/{namespaceName}/projectreleasebindings/{projectReleaseBindingName}',
          {
            params: {
              path: {
                namespaceName: request.namespaceName,
                projectReleaseBindingName: bindingName,
              },
            },
            body: updated,
          },
        );

        assertApiResponse(
          { data, error, response },
          'update project release binding',
        );

        const totalTime = Date.now() - startTime;
        this.logger.debug(
          `Project release binding updated for ${request.projectName} in ${request.environment}: Total: ${totalTime}ms`,
        );

        return data;
      }

      if (getResponse.status !== 404) {
        const errorDetail = getError ? JSON.stringify(getError) : '';
        throw new Error(
          `Failed to fetch project release binding ${bindingName}: ${
            getResponse.status
          } ${getResponse.statusText}${errorDetail ? ` ${errorDetail}` : ''}`,
        );
      }

      const newBinding = {
        metadata: {
          name: bindingName,
          namespace: request.namespaceName,
        },
        spec: {
          owner: {
            projectName: request.projectName,
          },
          environment: request.environment,
          projectRelease: request.releaseName,
          ...(request.environmentConfigs !== undefined
            ? { environmentConfigs: request.environmentConfigs }
            : {}),
        },
      };

      const {
        data: createData,
        error: createError,
        response: createResponse,
      } = await client.POST(
        '/api/v1/namespaces/{namespaceName}/projectreleasebindings',
        {
          params: {
            path: { namespaceName: request.namespaceName },
          },
          body: newBinding,
        },
      );

      // Concurrent create produced a 409 — refetch and return the existing
      // binding so the caller sees a consistent result.
      if (createResponse.status === 409) {
        this.logger.debug(
          `Project release binding ${bindingName} already exists (409 conflict), fetching existing`,
        );
        const {
          data: conflictExisting,
          error: conflictGetError,
          response: conflictGetResponse,
        } = await client.GET(
          '/api/v1/namespaces/{namespaceName}/projectreleasebindings/{projectReleaseBindingName}',
          {
            params: {
              path: {
                namespaceName: request.namespaceName,
                projectReleaseBindingName: bindingName,
              },
            },
          },
        );
        assertApiResponse(
          {
            data: conflictExisting,
            error: conflictGetError,
            response: conflictGetResponse,
          },
          'fetch project release binding after 409 conflict',
        );
        return conflictExisting;
      }

      assertApiResponse(
        { data: createData, error: createError, response: createResponse },
        'create project release binding',
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Project release binding created for ${request.projectName} in ${request.environment}: Total: ${totalTime}ms`,
      );

      return createData;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error updating project release binding for ${request.projectName} in ${request.environment} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Lists component releases for a specific component within a namespace.
   *
   * @param request.componentName - Name of the component to filter releases by
   * @param request.namespaceName - Name of the namespace
   * @returns Paginated list of component releases (frozen workload snapshots)
   */
  async listComponentReleases(
    request: {
      componentName: string;
      namespaceName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Listing component releases for ${request.componentName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const items = await fetchAllPages(cursor =>
        client
          .GET('/api/v1/namespaces/{namespaceName}/componentreleases', {
            params: {
              path: { namespaceName: request.namespaceName },
              query: { component: request.componentName, limit: 100, cursor },
            },
          })
          .then(res => {
            assertApiResponse(res, 'list component releases');
            return res.data;
          }),
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Component releases listed for ${request.componentName}: Total: ${totalTime}ms`,
      );

      return { items };
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error listing component releases for ${request.componentName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Fetches the (Cluster)ResourceType referenced by `resource.spec.type`
   * and returns its `spec.retainPolicy`, or `undefined` if neither the
   * type is set nor the field is populated. Errors are swallowed and
   * returned as undefined: the caller falls back to the built-in
   * default ('Delete') downstream, so a transient API failure never
   * blocks the env-info response.
   */
  private async fetchResourceTypeRetainPolicyDefault(
    client: ReturnType<typeof createOpenChoreoApiClient>,
    resource: NewResource | null,
    namespaceName: string,
  ): Promise<'Delete' | 'Retain' | undefined> {
    const typeRef = resource?.spec?.type;
    if (!typeRef?.kind || !typeRef.name) return undefined;

    try {
      if (typeRef.kind === 'ClusterResourceType') {
        const { data, error, response } = await client.GET(
          '/api/v1/clusterresourcetypes/{crtName}',
          { params: { path: { crtName: typeRef.name } } },
        );
        if (error || !response.ok) return undefined;
        return (data as any)?.spec?.retainPolicy;
      }
      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/resourcetypes/{rtName}',
        {
          params: {
            path: { namespaceName, rtName: typeRef.name },
          },
        },
      );
      if (error || !response.ok) return undefined;
      return (data as any)?.spec?.retainPolicy;
    } catch (err) {
      this.logger.warn(
        `Failed to fetch ${typeRef.kind} ${typeRef.name} for retainPolicy resolution: ${err}`,
      );
      return undefined;
    }
  }

  private createResourceEnvironment(
    envData: ModelsEnvironment,
    binding: NewResourceReleaseBinding | undefined,
    promotionTargets: any[] | undefined,
    latestRelease: string | undefined,
    resourceTypeRetainPolicyDefault: 'Delete' | 'Retain' | undefined,
  ): ResourceEnvironment {
    const envName = envData.displayName || envData.name;
    const envResourceName = envData.name;

    let status: 'Ready' | 'NotReady' | 'Failed' | undefined;
    let statusReason: string | undefined;
    let statusMessage: string | undefined;
    let lastDeployed: string | undefined;
    let resourceRelease: string | undefined;
    let outputs: ResourceBindingOutput[] | undefined;
    let bindingName: string | undefined;

    // Effective retain policy follows the inheritance chain: built-in
    // default ('Delete') ← (Cluster)ResourceType.spec.retainPolicy ←
    // ResourceReleaseBinding.spec.retainPolicy. The K8s controller does
    // the same resolution at delete-time; we mirror it here so the
    // Backstage UI shows what will actually happen instead of whatever
    // happens to be set on the binding spec.
    const resourceTypeDefault = resourceTypeRetainPolicyDefault ?? 'Delete';
    let retainPolicy: 'Delete' | 'Retain' = resourceTypeDefault;

    if (binding) {
      bindingName = binding.metadata?.name;
      resourceRelease = binding.spec?.resourceRelease;
      retainPolicy = binding.spec?.retainPolicy ?? resourceTypeDefault;
      // Use the Ready condition's lastTransitionTime as the deploy
      // timestamp. The aggregate Ready flips whenever Synced /
      // ResourcesReady / OutputsResolved transition, so promotes (which
      // push DP resources through a Pending → Ready cycle) bump it
      // naturally. Synced alone is unreliable here — its message keys
      // off the RenderedRelease name which is binding-stable across
      // promotes, so SetStatusCondition treats subsequent re-renders
      // as no-ops and never refreshes the timestamp. Falls back to
      // creationTimestamp on bindings the controller has not yet
      // reconciled.
      const readyCond = (
        binding.status?.conditions as
          | Array<{
              type?: string;
              lastTransitionTime?: string;
            }>
          | undefined
      )?.find(c => c.type === 'Ready');
      lastDeployed =
        readyCond?.lastTransitionTime ?? binding.metadata?.creationTimestamp;

      // Same Ready-condition derivation as the response transformer so the
      // env-info join and per-binding GET render identical status for the
      // same input (including observedGeneration handling + progressing/
      // intentional-undeploy reason filtering).
      const derived = deriveBindingStatusDetailed(binding as any);
      if (derived) {
        status = derived.status;
        statusReason = derived.reason;
        statusMessage = derived.message;
      }

      const rawOutputs = binding.status?.outputs;
      if (Array.isArray(rawOutputs) && rawOutputs.length > 0) {
        outputs = rawOutputs.map((o: any) => ({
          name: o.name,
          value: o.value,
          secretKeyRef: o.secretKeyRef
            ? { name: o.secretKeyRef.name, key: o.secretKeyRef.key }
            : undefined,
          configMapKeyRef: o.configMapKeyRef
            ? { name: o.configMapKeyRef.name, key: o.configMapKeyRef.key }
            : undefined,
        }));
      }
    }

    const result: ResourceEnvironment = {
      uid: envData.uid,
      name: envName,
      resourceName: envResourceName,
      dataPlaneRef: envData.dataPlaneRef?.name,
      dataPlaneKind: envData.dataPlaneRef?.kind as
        | 'DataPlane'
        | 'ClusterDataPlane'
        | undefined,
      bindingName,
      resourceRelease,
      retainPolicy,
      status,
      statusReason,
      statusMessage,
      lastDeployed,
      outputs,
      latestRelease,
    };

    if (promotionTargets && promotionTargets.length > 0) {
      result.promotionTargets = promotionTargets.map((ref: any) => ({
        name: ref.name,
        resourceName: ref.resourceName,
      }));
    }

    return result;
  }

  /**
   * Creates or updates a release binding for deploy/promote actions.
   * If the binding doesn't exist, creates it with POST.
   * If it exists, updates it with PUT (merging overrides + releaseName + setting state to Active).
   *
   * This replaces the two-step flow of patchReleaseBindingOverrides + deployRelease/promoteToEnvironment.
   */
  async updateReleaseBinding(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      environment: string;
      componentTypeEnvironmentConfigs?: any;
      traitEnvironmentConfigs?: any;
      workloadOverrides?: any;
      releaseName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Updating release binding for component ${request.componentName} in environment ${request.environment}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const existing = await this.findReleaseBinding(client, request);
      const bindingName = releaseBindingName(
        request.componentName,
        request.environment,
        request.releaseLine,
      );

      if (existing) {
        // Binding exists — update it with PUT
        const updated = {
          ...existing,
          spec: {
            ...existing.spec!,
            releaseName: request.releaseName,
            state: 'Active' as const,
            ...(request.componentTypeEnvironmentConfigs !== undefined
              ? {
                  componentTypeEnvironmentConfigs:
                    request.componentTypeEnvironmentConfigs,
                }
              : {}),
            ...(request.traitEnvironmentConfigs !== undefined
              ? { traitEnvironmentConfigs: request.traitEnvironmentConfigs }
              : {}),
            ...(request.workloadOverrides !== undefined
              ? { workloadOverrides: request.workloadOverrides }
              : {}),
          },
        };

        const { data, error, response } = await client.PUT(
          '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}',
          {
            params: {
              path: {
                namespaceName: request.namespaceName,
                releaseBindingName: existing.metadata.name,
              },
            },
            body: updated,
          },
        );

        assertApiResponse({ data, error, response }, 'update release binding');

        const totalTime = Date.now() - startTime;
        this.logger.debug(
          `Release binding updated for ${request.componentName} in ${request.environment}: Total: ${totalTime}ms`,
        );

        return data;
      }

      // The line has no binding in the environment, so create it with POST
      const newBinding = {
        metadata: {
          name: bindingName,
          namespace: request.namespaceName,
        },
        spec: {
          owner: {
            projectName: request.projectName,
            componentName: request.componentName,
            ...(request.releaseLine
              ? { releaseLine: request.releaseLine }
              : {}),
          },
          environment: request.environment,
          releaseName: request.releaseName,
          state: 'Active' as const,
          ...(request.componentTypeEnvironmentConfigs !== undefined
            ? {
                componentTypeEnvironmentConfigs:
                  request.componentTypeEnvironmentConfigs,
              }
            : {}),
          ...(request.traitEnvironmentConfigs !== undefined
            ? { traitEnvironmentConfigs: request.traitEnvironmentConfigs }
            : {}),
          ...(request.workloadOverrides !== undefined
            ? { workloadOverrides: request.workloadOverrides }
            : {}),
        },
      };

      const {
        data: createData,
        error: createError,
        response: createResponse,
      } = await client.POST(
        '/api/v1/namespaces/{namespaceName}/releasebindings',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
            },
          },
          body: newBinding,
        },
      );

      // 409 Conflict: the name is taken, by this line's binding created
      // concurrently, or by a binding of another component or line.
      if (createResponse.status === 409) {
        this.logger.debug(
          `Release binding ${bindingName} already exists (409 conflict), looking it up by owner`,
        );
        const concurrent = await this.findReleaseBinding(client, request);
        if (concurrent) {
          return concurrent;
        }
        throw new ConflictError(
          `Cannot create release binding ${bindingName} for ${describeOwner(
            request.componentName,
            request.releaseLine,
          )}: another component or release line has a binding with that name`,
        );
      }

      assertApiResponse(
        { data: createData, error: createError, response: createResponse },
        'create release binding',
      );

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Release binding created for ${request.componentName} in ${request.environment}: Total: ${totalTime}ms`,
      );

      return createData;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error updating release binding for ${request.componentName} in ${request.environment} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Patches a release binding with component type environment overrides.
   * Fails when the line has no binding in the environment.
   *
   * @param {Object} request - The request parameters
   * @param {string} request.componentName - Name of the component
   * @param {string} request.projectName - Name of the project containing the component
   * @param {string} request.namespaceName - Name of the namespace
   * @param {string} request.environment - Environment to patch binding for
   * @param {any} request.componentTypeEnvironmentConfigs - Component type environment overrides to apply
   * @param {any} request.traitEnvironmentConfigs - Trait-specific overrides to apply
   * @param {any} request.workloadOverrides - Workload container overrides to apply
   * @returns {Promise<any>} Updated binding response
   */
  async patchReleaseBindingOverrides(
    request: {
      componentName: string;
      projectName: string;
      namespaceName: string;
      releaseLine?: string;
      environment: string;
      componentTypeEnvironmentConfigs: any;
      traitEnvironmentConfigs?: any;
      workloadOverrides?: any;
      releaseName?: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Patching release binding overrides for component ${request.componentName} in environment ${request.environment}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      // New API uses PUT (full update): find the binding, merge overrides, PUT back
      const existing = await this.findReleaseBinding(client, request);
      if (!existing) {
        throw new NotFoundError(
          `No release binding of ${describeOwner(
            request.componentName,
            request.releaseLine,
          )} in environment ${request.environment}`,
        );
      }

      const updated = {
        ...existing,
        spec: {
          ...existing.spec!,
          componentTypeEnvironmentConfigs:
            request.componentTypeEnvironmentConfigs,
          traitEnvironmentConfigs: request.traitEnvironmentConfigs,
          workloadOverrides: request.workloadOverrides,
          ...(request.releaseName ? { releaseName: request.releaseName } : {}),
        },
      };

      const { data, error, response } = await client.PUT(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: existing.metadata.name,
            },
          },
          body: updated,
        },
      );

      assertApiResponse({ data, error, response }, 'patch release binding');

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Release binding patched for ${request.componentName} in ${request.environment}: Total: ${totalTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error patching release binding for ${request.componentName} in ${request.environment} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Fetches the resource tree for a specific release binding.
   * Returns hierarchical resource data grouped by releases for tree visualization.
   *
   * @param {Object} request - The request parameters
   * @param {string} request.namespaceName - Name of the namespace
   * @param {string} request.releaseBindingName - Name of the release binding
   * @returns {Promise<any>} Resource tree data with releases and nodes
   */
  async fetchResourceTree(
    request: {
      namespaceName: string;
      releaseBindingName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching resource tree for release binding ${request.releaseBindingName} in namespace ${request.namespaceName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}/k8sresources/tree',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: request.releaseBindingName,
            },
          },
        },
      );

      assertApiResponse({ data, error, response }, 'fetch resource tree');

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Resource tree fetched for release binding ${request.releaseBindingName}: Total: ${totalTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching resource tree for release binding ${request.releaseBindingName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  async fetchResourceEvents(
    request: {
      namespaceName: string;
      releaseBindingName: string;
      group: string;
      version: string;
      kind: string;
      name: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching resource events for ${request.kind}/${request.name} in release binding ${request.releaseBindingName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}/k8sresources/events',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: request.releaseBindingName,
            },
            query: {
              ...(request.group ? { group: request.group } : {}),
              version: request.version,
              kind: request.kind,
              name: request.name,
            },
          },
        },
      );

      assertApiResponse({ data, error, response }, 'fetch resource events');

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Resource events fetched for ${request.kind}/${request.name} in release binding ${request.releaseBindingName}: Total: ${totalTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching resource events for ${request.kind}/${request.name} in release binding ${request.releaseBindingName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /**
   * Fetches the live resource tree of an endpoint release binding: the
   * Kubernetes resources its rendered releases deploy, such as routes and
   * policies, in the same shape as a release binding's tree.
   */
  async fetchEndpointResourceTree(
    request: {
      namespaceName: string;
      endpointReleaseBindingName: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching resource tree for endpoint release binding ${request.endpointReleaseBindingName} in namespace ${request.namespaceName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/endpointreleasebindings/{endpointReleaseBindingName}/k8sresources/tree',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              endpointReleaseBindingName: request.endpointReleaseBindingName,
            },
          },
        },
      );

      assertApiResponse(
        { data, error, response },
        'fetch endpoint resource tree',
      );

      this.logger.debug(
        `Resource tree fetched for endpoint release binding ${
          request.endpointReleaseBindingName
        }: Total: ${Date.now() - startTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      this.logger.error(
        `Error fetching resource tree for endpoint release binding ${
          request.endpointReleaseBindingName
        } (${Date.now() - startTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }

  /** Fetches the events of one resource in an endpoint release binding's tree. */
  async fetchEndpointResourceEvents(
    request: {
      namespaceName: string;
      endpointReleaseBindingName: string;
      group: string;
      version: string;
      kind: string;
      name: string;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching resource events for ${request.kind}/${request.name} in endpoint release binding ${request.endpointReleaseBindingName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/endpointreleasebindings/{endpointReleaseBindingName}/k8sresources/events',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              endpointReleaseBindingName: request.endpointReleaseBindingName,
            },
            query: {
              ...(request.group ? { group: request.group } : {}),
              version: request.version,
              kind: request.kind,
              name: request.name,
            },
          },
        },
      );

      assertApiResponse(
        { data, error, response },
        'fetch endpoint resource events',
      );

      this.logger.debug(
        `Resource events fetched for ${request.kind}/${
          request.name
        } in endpoint release binding ${
          request.endpointReleaseBindingName
        }: Total: ${Date.now() - startTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      this.logger.error(
        `Error fetching resource events for ${request.kind}/${
          request.name
        } in endpoint release binding ${request.endpointReleaseBindingName} (${
          Date.now() - startTime
        }ms):`,
        error as Error,
      );
      throw error;
    }
  }

  async fetchPodLogs(
    request: {
      namespaceName: string;
      releaseBindingName: string;
      podName: string;
      sinceSeconds?: number;
    },
    token?: string,
  ) {
    const startTime = Date.now();
    this.logger.debug(
      `Fetching pod logs for ${request.podName} in release binding ${request.releaseBindingName}`,
    );

    try {
      const client = createOpenChoreoApiClient({
        baseUrl: this.baseUrl,
        token,
        logger: this.logger,
      });

      const { data, error, response } = await client.GET(
        '/api/v1/namespaces/{namespaceName}/releasebindings/{releaseBindingName}/k8sresources/logs',
        {
          params: {
            path: {
              namespaceName: request.namespaceName,
              releaseBindingName: request.releaseBindingName,
            },
            query: {
              podName: request.podName,
              sinceSeconds: request.sinceSeconds,
            },
          },
        },
      );

      assertApiResponse({ data, error, response }, 'fetch pod logs');

      const totalTime = Date.now() - startTime;
      this.logger.debug(
        `Pod logs fetched for ${request.podName} in release binding ${request.releaseBindingName}: Total: ${totalTime}ms`,
      );

      return data;
    } catch (error: unknown) {
      const totalTime = Date.now() - startTime;
      this.logger.error(
        `Error fetching pod logs for ${request.podName} in release binding ${request.releaseBindingName} (${totalTime}ms):`,
        error as Error,
      );
      throw error;
    }
  }
}
