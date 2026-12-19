import {
  InputError,
  NotFoundError,
  NotAllowedError,
  ConflictError,
  AuthenticationError,
} from '@backstage/errors';
import express from 'express';
import Router from 'express-promise-router';
import { EnvironmentInfoService } from './services/EnvironmentService/EnvironmentInfoService';
import { ComponentEndpointFollowService } from './services/EnvironmentService/ComponentEndpointFollowService';
import { BuildInfoService } from './services/BuildService/BuildInfoService';
import {
  CellDiagramService,
  WorkloadService,
  SecretReferencesService,
  SecretsService,
} from './types';
import { ComponentInfoService } from './services/ComponentService/ComponentInfoService';
import { ProjectInfoService } from './services/ProjectService/ProjectInfoService';
import { DashboardInfoService } from './services/DashboardService/DashboardInfoService';
import { TraitInfoService } from './services/TraitService/TraitInfoService';
import { ClusterTraitInfoService } from './services/ClusterTraitService/ClusterTraitInfoService';
import { ClusterComponentTypeInfoService } from './services/ClusterComponentTypeService/ClusterComponentTypeInfoService';
import { ResourceTypeInfoService } from './services/ResourceTypeService/ResourceTypeInfoService';
import { ClusterResourceTypeInfoService } from './services/ClusterResourceTypeService/ClusterResourceTypeInfoService';
import {
  ResourceReleaseInfoService,
  type ResourceReleaseSchemaSection,
} from './services/ResourceReleaseService/ResourceReleaseInfoService';
import { EndpointInfoService } from './services/EndpointService/EndpointInfoService';
import {
  ProjectReleaseInfoService,
  type ProjectReleaseSchemaSection,
} from './services/ProjectReleaseService/ProjectReleaseInfoService';
import { ReleaseBindingRevisionService } from './services/ReleaseBindingRevisionService/ReleaseBindingRevisionService';
import {
  parseBindingKind,
  parseExpectedBindingGeneration,
  parseHistoryLimit,
  parseRollbackMessage,
} from './utils/revisionRequestParsers';
import { PlatformResourceService } from './services/PlatformResourceService/PlatformResourceService';
import { WirelogsInfoService } from './services/WirelogsService/WirelogsInfoService';
import { VersionService } from './services/VersionService/VersionService';
import { AuthzService } from './services/AuthzService/AuthzService';
import { DataPlaneInfoService } from './services/DataPlaneService/DataPlaneInfoService';
import { ClusterDataPlaneInfoService } from './services/ClusterDataPlaneService/ClusterDataPlaneInfoService';
import {
  OpenChoreoTokenService,
  createUserTokenMiddleware,
  getUserTokenFromRequest,
  createRequireAuthMiddleware,
} from '@openchoreo/openchoreo-auth';
import { execSessionStore } from './ExecSessionStore';
import type { AuthService, LoggerService } from '@backstage/backend-plugin-api';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import {
  CHOREO_ANNOTATIONS,
  MAX_ENDPOINT_BACKEND_WEIGHT,
  isEndpointBackendWeight,
  reservedReleaseLineNameError,
  toStoredReleaseLine,
  type ReleaseLineResource,
  emptyEndpointFollowResult,
  type EndpointFollowResult,
} from '@openchoreo/backstage-plugin-common';
import {
  translateReleaseLineToEntity,
  type AnnotationStore,
  type ImmediateCatalogService,
} from '@openchoreo/backstage-plugin-catalog-backend-module';
import {
  transformReleaseBinding,
  transformResourceReleaseBinding,
  transformProjectReleaseBinding,
} from './services/transformers';

const CLUSTER_SCOPED_KINDS = [
  'clustercomponenttypes',
  'clusterresourcetypes',
  'clusterendpointtypes',
  'clusterprojecttypes',
  'clustertraits',
  'clusterworkflows',
  'clusterdataplanes',
  'clusterobservabilityplanes',
  'clusterworkflowplanes',
] as const;

const VALID_PLATFORM_RESOURCE_KINDS = [
  'namespaces',
  'projects',
  'componenttypes',
  'resourcetypes',
  'projecttypes',
  'resources',
  'endpoints',
  'endpointtypes',
  'traits',
  'workflows',
  'component-workflows',
  'components',
  'environments',
  'observabilityalertsnotificationchannels',
  'dataplanes',
  'workflowplanes',
  'observabilityplanes',
  'deploymentpipelines',
  ...CLUSTER_SCOPED_KINDS,
] as const;

export type PlatformResourceKind =
  (typeof VALID_PLATFORM_RESOURCE_KINDS)[number];

/**
 * The release line a request names in its query or body. The main line, by
 * name or omitted, is undefined, so `main` is never written into a resource.
 */
function requestReleaseLine(req: express.Request): string | undefined {
  const value = req.query.releaseLine ?? req.body?.releaseLine;
  return typeof value === 'string' ? toStoredReleaseLine(value) : undefined;
}

const ENDPOINT_BACKEND_WEIGHT_ERROR = `weight must be an integer from 0 to ${MAX_ENDPOINT_BACKEND_WEIGHT}`;

export async function createRouter({
  environmentInfoService,
  cellDiagramInfoService,
  buildInfoService,
  componentInfoService,
  projectInfoService,
  workloadInfoService,
  dashboardInfoService,
  traitInfoService,
  clusterTraitInfoService,
  clusterComponentTypeInfoService,
  resourceTypeInfoService,
  clusterResourceTypeInfoService,
  resourceReleaseInfoService,
  endpointInfoService,
  componentEndpointFollowService,
  projectReleaseInfoService,
  releaseBindingRevisionService,
  secretReferencesInfoService,
  secretsService,
  authzService,
  dataPlaneInfoService,
  clusterDataPlaneInfoService,
  platformResourceService,
  wirelogsInfoService,
  versionService,
  annotationStore,
  immediateCatalog,
  defaultOwner,
  catalogService,
  auth,
  tokenService,
  authEnabled,
  wirelogsStreamTimeoutMs,
  logger,
}: {
  environmentInfoService: EnvironmentInfoService;
  cellDiagramInfoService: CellDiagramService;
  buildInfoService: BuildInfoService;
  componentInfoService: ComponentInfoService;
  projectInfoService: ProjectInfoService;
  workloadInfoService: WorkloadService;
  dashboardInfoService: DashboardInfoService;
  traitInfoService: TraitInfoService;
  clusterTraitInfoService: ClusterTraitInfoService;
  clusterComponentTypeInfoService: ClusterComponentTypeInfoService;
  resourceTypeInfoService: ResourceTypeInfoService;
  clusterResourceTypeInfoService: ClusterResourceTypeInfoService;
  resourceReleaseInfoService: ResourceReleaseInfoService;
  endpointInfoService: EndpointInfoService;
  componentEndpointFollowService: ComponentEndpointFollowService;
  projectReleaseInfoService: ProjectReleaseInfoService;
  releaseBindingRevisionService: ReleaseBindingRevisionService;
  secretReferencesInfoService: SecretReferencesService;
  secretsService: SecretsService;
  authzService: AuthzService;
  dataPlaneInfoService: DataPlaneInfoService;
  clusterDataPlaneInfoService: ClusterDataPlaneInfoService;
  platformResourceService: PlatformResourceService;
  wirelogsInfoService: WirelogsInfoService;
  versionService: VersionService;
  annotationStore: AnnotationStore;
  immediateCatalog: ImmediateCatalogService;
  defaultOwner: string;
  catalogService: CatalogService;
  auth: AuthService;
  tokenService: OpenChoreoTokenService;
  authEnabled: boolean;
  /** Hard cap (ms) on a single wirelogs SSE stream before the server ends it. */
  wirelogsStreamTimeoutMs: number;
  logger: LoggerService;
}): Promise<express.Router> {
  /**
   * Runs the step that takes a component's Endpoints with it. The component's
   * own change has already been made, so a failure here is reported with the
   * result rather than failing the request.
   */
  const followEndpoints = async (
    step: () => Promise<EndpointFollowResult>,
  ): Promise<EndpointFollowResult> => {
    try {
      return await step();
    } catch (error) {
      logger.warn(
        `The component's Endpoints couldn't follow it: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      const result = emptyEndpointFollowResult();
      result.failed.push({
        endpoint: '',
        reason: error instanceof Error ? error.message : String(error),
      });
      return result;
    }
  };

  const router = Router();
  router.use(express.json());

  // Add middleware to extract and cache user's IDP token from request headers
  router.use(createUserTokenMiddleware(tokenService));

  // Middleware to require authentication for mutating operations
  // When auth is enabled, POST/PUT/PATCH/DELETE operations require a valid user token
  const requireAuth = createRequireAuthMiddleware(tokenService, authEnabled);

  // Deployed OpenRiti platform version — upstream endpoint is public
  // (`security: []`), so no auth middleware here.
  router.get('/platform-version', async (_req, res) => {
    res.json(await versionService.fetchPlatformVersion());
  });

  router.get('/deploy', async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.fetchDeploymentInfo(
        {
          componentName: componentName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
          releaseLine: requestReleaseLine(req),
        },
        userToken,
      ),
    );
  });

  router.delete('/delete-release-binding', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName, environment } = req.body;

    if (!componentName || !projectName || !namespaceName || !environment) {
      throw new InputError(
        'componentName, projectName, namespaceName and environment are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const owner = {
      componentName: componentName as string,
      projectName: projectName as string,
      namespaceName: namespaceName as string,
      releaseLine: requestReleaseLine(req),
    };
    // Once the component's binding is found, the line's own Endpoints go
    // first, like a garbage collection, so their routes are gone before the
    // workload they point at. One that can't be removed is reported; the
    // component's deployment is removed regardless.
    let endpoints: EndpointFollowResult | undefined;
    const environments = await environmentInfoService.deleteReleaseBinding(
      { ...owner, environment: environment as string },
      userToken,
      async () => {
        endpoints = await followEndpoints(() =>
          componentEndpointFollowService.remove(
            { ...owner, environment: environment as string },
            userToken,
          ),
        );
      },
    );
    res.json({ environments, endpoints });
  });

  router.patch('/update-binding', requireAuth, async (req, res) => {
    const {
      componentName,
      projectName,
      namespaceName,
      bindingName,
      releaseState,
    } = req.body;

    if (
      !componentName ||
      !projectName ||
      !namespaceName ||
      !bindingName ||
      !releaseState
    ) {
      throw new InputError(
        'componentName, projectName, namespaceName, bindingName and releaseState are required in request body',
      );
    }

    if (!['Active', 'Suspend', 'Undeploy'].includes(releaseState)) {
      throw new InputError(
        'releaseState must be one of: Active, Suspend, Undeploy',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    // Suspending, undeploying and redeploying change only the component's
    // binding. Its Endpoints' bindings stay as they are, keeping their release
    // and environment settings: an Endpoint is its own resource, managed from
    // its Deploy tab. Removing the deployment (delete-release-binding) is what
    // takes them out.
    res.json(
      await environmentInfoService.updateComponentBinding(
        {
          componentName: componentName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
          releaseLine: requestReleaseLine(req),
          bindingName: bindingName as string,
          releaseState: releaseState as 'Active' | 'Suspend' | 'Undeploy',
        },
        userToken,
      ),
    );
  });

  router.post('/rollout-restart-binding', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName, bindingName } = req.body;

    if (!componentName || !projectName || !namespaceName || !bindingName) {
      throw new InputError(
        'componentName, projectName, namespaceName and bindingName are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.rolloutRestartReleaseBinding(
        {
          componentName: componentName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
          releaseLine: requestReleaseLine(req),
          bindingName: bindingName as string,
        },
        userToken,
      ),
    );
  });

  router.get(
    '/cell-diagram',
    async (req: express.Request, res: express.Response) => {
      const {
        projectName,
        namespaceName,
        environmentName,
        startTime,
        endTime,
      } = req.query;

      if (!projectName || !namespaceName) {
        throw new InputError(
          'projectName and namespaceName are required query parameters',
        );
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await cellDiagramInfoService.fetchProjectInfo(
          {
            projectName: projectName as string,
            namespaceName: namespaceName as string,
            environmentName: environmentName as string | undefined,
            startTime: startTime as string | undefined,
            endTime: endTime as string | undefined,
          },
          userToken,
        ),
      );
    },
  );

  router.get(
    '/namespace-cell-diagram',
    async (req: express.Request, res: express.Response) => {
      const { namespaceName } = req.query;

      if (!namespaceName) {
        throw new InputError('namespaceName is a required query parameter');
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await cellDiagramInfoService.fetchNamespaceInfo(
          { namespaceName: namespaceName as string },
          userToken,
        ),
      );
    },
  );

  // Endpoint for listing traits
  router.get('/traits', async (req, res) => {
    const { namespaceName, page, pageSize } = req.query;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await traitInfoService.fetchTraits(
        namespaceName as string,
        page ? parseInt(page as string, 10) : undefined,
        pageSize ? parseInt(pageSize as string, 10) : undefined,
        userToken,
      ),
    );
  });

  // Endpoint for fetching addon schema
  router.get('/trait-schema', async (req, res) => {
    const { namespaceName, traitName } = req.query;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    if (!traitName) {
      throw new InputError('traitName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await traitInfoService.fetchTraitSchema(
        namespaceName as string,
        traitName as string,
        userToken,
      ),
    );
  });

  // Endpoint for listing cluster traits
  router.get('/cluster-traits', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);
    res.json(await clusterTraitInfoService.fetchClusterTraits(userToken));
  });

  // Endpoint for fetching cluster trait schema
  router.get('/cluster-trait-schema', async (req, res) => {
    const { clusterTraitName } = req.query;

    if (!clusterTraitName) {
      throw new InputError('clusterTraitName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await clusterTraitInfoService.fetchClusterTraitSchema(
        clusterTraitName as string,
        userToken,
      ),
    );
  });

  // Endpoint for listing cluster component types
  router.get('/cluster-component-types', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);
    res.json(
      await clusterComponentTypeInfoService.fetchClusterComponentTypes(
        userToken,
      ),
    );
  });

  // Endpoint for fetching namespace-scoped component type schema
  router.get('/component-type-schema', async (req, res) => {
    const { namespaceName, ctName } = req.query;

    if (!namespaceName || !ctName) {
      throw new InputError(
        'namespaceName and ctName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await componentInfoService.fetchComponentTypeSchema(
        namespaceName as string,
        ctName as string,
        userToken,
      ),
    );
  });

  // Endpoint for fetching cluster component type schema
  router.get('/cluster-component-type-schema', async (req, res) => {
    const { cctName } = req.query;

    if (!cctName) {
      throw new InputError('cctName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await clusterComponentTypeInfoService.fetchClusterComponentTypeSchema(
        cctName as string,
        userToken,
      ),
    );
  });

  // Endpoint for fetching namespace-scoped resource type schema
  router.get('/resource-type-schema', async (req, res) => {
    const { namespaceName, rtName } = req.query;

    if (!namespaceName || !rtName) {
      throw new InputError(
        'namespaceName and rtName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await resourceTypeInfoService.fetchResourceTypeSchema(
        namespaceName as string,
        rtName as string,
        userToken,
      ),
    );
  });

  // Endpoint for fetching a frozen schema section snapshotted on a
  // ResourceRelease. Pinned-release flows (override wizard) use this so
  // form validation matches what the release was actually cut against,
  // not the live (Cluster)ResourceType which may have drifted.
  router.get('/resource-release', async (req, res) => {
    const { namespaceName, releaseName } = req.query;

    if (!namespaceName || !releaseName) {
      throw new InputError(
        'namespaceName and releaseName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await resourceReleaseInfoService.fetchResourceRelease(
        namespaceName as string,
        releaseName as string,
        userToken,
      ),
    );
  });

  router.get('/resource-release-schema', async (req, res) => {
    const { namespaceName, releaseName, section } = req.query;
    const allowedSections: ResourceReleaseSchemaSection[] = [
      'parameters',
      'environmentConfigs',
    ];

    if (!namespaceName || !releaseName) {
      throw new InputError(
        'namespaceName and releaseName are required query parameters',
      );
    }
    if (
      !section ||
      !allowedSections.includes(section as ResourceReleaseSchemaSection)
    ) {
      throw new InputError(
        `section must be one of: ${allowedSections.join(', ')}`,
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await resourceReleaseInfoService.fetchResourceReleaseSchema(
        namespaceName as string,
        releaseName as string,
        section as ResourceReleaseSchemaSection,
        userToken,
      ),
    );
  });

  // Endpoint for fetching cluster resource type schema
  router.get('/cluster-resource-type-schema', async (req, res) => {
    const { crtName } = req.query;

    if (!crtName) {
      throw new InputError('crtName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await clusterResourceTypeInfoService.fetchClusterResourceTypeSchema(
        crtName as string,
        userToken,
      ),
    );
  });

  // Endpoint for fetching the declared outputs[] of a namespace-scoped
  // ResourceType. Consumed by the resource-dependency editor to render
  // one row per output with the appropriate env/file binding controls.
  router.get('/resource-type-outputs', async (req, res) => {
    const { namespaceName, rtName } = req.query;

    if (!namespaceName || !rtName) {
      throw new InputError(
        'namespaceName and rtName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await resourceTypeInfoService.fetchResourceTypeOutputs(
        namespaceName as string,
        rtName as string,
        userToken,
      ),
    );
  });

  // Endpoint for fetching the declared outputs[] of a ClusterResourceType.
  router.get('/cluster-resource-type-outputs', async (req, res) => {
    const { crtName } = req.query;

    if (!crtName) {
      throw new InputError('crtName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await clusterResourceTypeInfoService.fetchClusterResourceTypeOutputs(
        crtName as string,
        userToken,
      ),
    );
  });

  // Endpoint for listing component traits
  router.get('/component-traits', async (req, res) => {
    const { namespaceName, projectName, componentName } = req.query;

    if (!namespaceName || !projectName || !componentName) {
      throw new InputError(
        'namespaceName, projectName and componentName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await traitInfoService.fetchComponentTraits(
        namespaceName as string,
        projectName as string,
        componentName as string,
        userToken,
      ),
    );
  });

  // Endpoint for updating component traits
  router.put('/component-traits', requireAuth, async (req, res) => {
    const { namespaceName, projectName, componentName, traits } = req.body;

    if (!namespaceName || !projectName || !componentName) {
      throw new InputError(
        'namespaceName, projectName and componentName are required in request body',
      );
    }

    if (!traits || !Array.isArray(traits)) {
      throw new InputError('traits must be an array in request body');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await traitInfoService.updateComponentTraits(
        namespaceName as string,
        projectName as string,
        componentName as string,
        { traits },
        userToken,
      ),
    );
  });
  // Endpoint for updating component config (traits and/or parameters)
  router.put('/component-config', requireAuth, async (req, res) => {
    const { namespaceName, componentName, traits, parameters } = req.body;

    if (!namespaceName || !componentName) {
      throw new InputError(
        'namespaceName and componentName are required in request body',
      );
    }

    if (traits !== undefined && !Array.isArray(traits)) {
      throw new InputError('traits must be an array if provided');
    }

    if (parameters !== undefined && typeof parameters !== 'object') {
      throw new InputError('parameters must be an object if provided');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await componentInfoService.updateComponentConfig(
        namespaceName as string,
        componentName as string,
        traits,
        parameters,
        userToken,
      ),
    );
  });

  router.get('/builds', async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await buildInfoService.fetchBuilds(
        namespaceName as string,
        projectName as string,
        componentName as string,
        requestReleaseLine(req),
        userToken,
      ),
    );
  });

  router.post('/builds', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName, commit } = req.body;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await buildInfoService.triggerBuild(
        namespaceName as string,
        projectName as string,
        componentName as string,
        commit as string | undefined,
        userToken,
      ),
    );
  });

  router.get('/component', async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await componentInfoService.fetchComponentDetails(
        namespaceName as string,
        projectName as string,
        componentName as string,
        userToken,
      ),
    );
  });

  router.patch('/component', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName, autoDeploy } = req.body;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required in request body',
      );
    }

    if (autoDeploy === undefined || typeof autoDeploy !== 'boolean') {
      throw new InputError('autoDeploy must be a boolean value');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await componentInfoService.patchComponent(
        namespaceName as string,
        projectName as string,
        componentName as string,
        autoDeploy as boolean,
        userToken,
      ),
    );
  });

  router.get('/project', async (req, res) => {
    const { projectName, namespaceName } = req.query;

    if (!projectName || !namespaceName) {
      throw new InputError(
        'projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await projectInfoService.fetchProjectDetails(
        namespaceName as string,
        projectName as string,
        userToken,
      ),
    );
  });

  router.get('/deployment-pipeline', async (req, res) => {
    const { projectName, namespaceName } = req.query;

    if (!projectName || !namespaceName) {
      throw new InputError(
        'projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await projectInfoService.fetchProjectDeploymentPipeline(
        namespaceName as string,
        projectName as string,
        userToken,
      ),
    );
  });

  router.get('/workload', async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const result = await workloadInfoService.fetchWorkloadInfo(
      {
        componentName: componentName as string,
        projectName: projectName as string,
        namespaceName: namespaceName as string,
        releaseLine: requestReleaseLine(req),
      },
      userToken,
    );

    if (!result) {
      throw new NotFoundError('No workload found for this component');
    }
    res.json(result);
  });

  router.post('/workload', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName, isNew } = req.query;
    const workload = req.body;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    if (!workload || typeof workload !== 'object' || Array.isArray(workload)) {
      throw new InputError(
        'Workload resource object is required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    try {
      const result = await workloadInfoService.applyWorkload(
        {
          componentName: componentName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
          releaseLine: requestReleaseLine(req),
          workload,
          isNew: isNew === 'true',
        },
        userToken,
      );

      res.json(result);
    } catch (error) {
      let statusCode = 500;
      if (error instanceof InputError) {
        statusCode = 400;
      } else if (error instanceof AuthenticationError) {
        statusCode = 401;
      } else if (error instanceof NotAllowedError) {
        statusCode = 403;
      } else if (error instanceof NotFoundError) {
        statusCode = 404;
      } else if (error instanceof ConflictError) {
        statusCode = 409;
      }
      res.status(statusCode).json({
        error: {
          message: error instanceof Error ? error.message : 'Unknown error',
          name: error instanceof Error ? error.name : 'UnknownError',
        },
      });
    }
  });

  router.post('/dashboard/bindings-count', async (req, res) => {
    const { components } = req.body;

    if (!components || !Array.isArray(components)) {
      throw new InputError('components array is required in request body');
    }

    const userToken = getUserTokenFromRequest(req);

    try {
      const totalBindings =
        await dashboardInfoService.fetchComponentsBindingsCount(
          components,
          userToken,
        );

      res.json({ totalBindings });
    } catch (error) {
      res.status(500).json({
        error: {
          message: error instanceof Error ? error.message : 'Unknown error',
          name: error instanceof Error ? error.name : 'UnknownError',
        },
      });
    }
  });

  router.post('/create-release', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;
    const { releaseName } = req.body;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.createComponentRelease(
        {
          componentName: componentName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
          releaseLine: requestReleaseLine(req),
          releaseName: releaseName as string | undefined,
        },
        userToken,
      ),
    );
  });

  router.post('/deploy-release', requireAuth, async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;
    const { releaseName } = req.body;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    if (!releaseName) {
      throw new InputError('releaseName is required in request body');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.deployRelease(
        {
          componentName: componentName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
          releaseLine: requestReleaseLine(req),
          releaseName: releaseName as string,
        },
        userToken,
      ),
    );
  });

  router.get('/component-release-schema', async (req, res) => {
    const { componentName, projectName, namespaceName, releaseName } =
      req.query;

    if (!componentName || !projectName || !namespaceName || !releaseName) {
      throw new InputError(
        'componentName, projectName, namespaceName and releaseName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const schema = await environmentInfoService.fetchComponentReleaseSchema(
      {
        componentName: componentName as string,
        projectName: projectName as string,
        namespaceName: namespaceName as string,
        releaseName: releaseName as string,
      },
      userToken,
    );
    res.json({
      success: true,
      data: schema,
      message: 'Schema fetched successfully',
    });
  });

  router.get('/component-release', async (req, res) => {
    const { namespaceName, releaseName } = req.query;

    if (!namespaceName || !releaseName) {
      throw new InputError(
        'namespaceName and releaseName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const release = await environmentInfoService.fetchComponentRelease(
      {
        namespaceName: namespaceName as string,
        releaseName: releaseName as string,
      },
      userToken,
    );
    res.json({
      success: true,
      data: release,
    });
  });

  router.get('/release-bindings', async (req, res) => {
    const { componentName, projectName, namespaceName } = req.query;

    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const rawBindings = await environmentInfoService.fetchReleaseBindings(
      {
        componentName: componentName as string,
        projectName: projectName as string,
        namespaceName: namespaceName as string,
        releaseLine: requestReleaseLine(req),
        allReleaseLines: req.query.allReleaseLines === 'true',
      },
      userToken,
    );
    const items = ((rawBindings as any)?.items ?? []).map((binding: any) =>
      transformReleaseBinding(binding),
    );
    res.json({ success: true, data: { items } });
  });

  router.get('/release-lines', async (req, res) => {
    const { componentName, namespaceName } = req.query;

    if (!componentName || !namespaceName) {
      throw new InputError(
        'componentName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const items = await componentInfoService.fetchReleaseLines(
      namespaceName as string,
      componentName as string,
      userToken,
    );
    res.json({ success: true, data: { items } });
  });

  /**
   * Adds a release line created from the UI to the catalog right away, owned
   * like its component. Best effort: the next sync adds it otherwise.
   */
  const insertReleaseLineEntity = async (
    namespaceName: string,
    componentName: string,
    releaseLine: ReleaseLineResource,
    userToken?: string,
  ) => {
    try {
      const credentials = await auth.getOwnServiceCredentials();
      const component = await catalogService.getEntityByRef(
        `component:${namespaceName}/${componentName}`,
        { credentials },
      );
      const spec = releaseLine.spec;
      // The catalog entity keeps only the component's resolved source
      // location, so the workflow parameters a line overrides come from the API.
      const componentWorkflow = await componentInfoService
        .fetchComponentDetails(
          namespaceName,
          spec?.owner.projectName ?? '',
          componentName,
          userToken,
        )
        .then(
          details => details.componentWorkflow,
          () => undefined,
        );
      await immediateCatalog.insertEntity(
        translateReleaseLineToEntity(
          {
            name: releaseLine.metadata.name,
            description:
              releaseLine.metadata.annotations?.['openriti.dev/description'],
            projectName:
              spec?.owner.projectName ??
              (component?.spec?.system as string | undefined) ??
              '',
            componentName,
            autoDeploy: spec?.autoDeploy,
            parameters: spec?.parameters,
            traits: spec?.traits,
            workflow: spec?.workflow,
            createdAt:
              releaseLine.metadata.creationTimestamp ??
              new Date().toISOString(),
          },
          namespaceName,
          {
            locationKey: 'OpenRitiEntityProvider',
            defaultOwner:
              (component?.spec?.owner as string | undefined) ?? defaultOwner,
          },
          componentWorkflow,
        ),
      );
    } catch (err) {
      logger.warn(
        `Failed to add release line ${namespaceName}/${releaseLine.metadata.name} to the catalog; the next sync adds it: ${err}`,
      );
    }
  };

  /**
   * Updates the component's `has-release-lines` annotation in the catalog
   * right away, so its overview follows a line created or deleted from the UI.
   * Best effort: the next sync updates it otherwise.
   */
  const markComponentReleaseLines = async (
    namespaceName: string,
    componentName: string,
    hasLines: boolean,
  ) => {
    try {
      const credentials = await auth.getOwnServiceCredentials();
      const component = await catalogService.getEntityByRef(
        `component:${namespaceName}/${componentName}`,
        { credentials },
      );
      if (!component) return;
      const {
        uid: _uid,
        etag: _etag,
        generation: _generation,
        ...metadata
      } = component.metadata as typeof component.metadata & {
        generation?: number;
      };
      const annotations = { ...metadata.annotations };
      if (hasLines) {
        annotations[CHOREO_ANNOTATIONS.HAS_RELEASE_LINES] = 'true';
      } else {
        delete annotations[CHOREO_ANNOTATIONS.HAS_RELEASE_LINES];
      }
      await immediateCatalog.insertEntity({
        apiVersion: component.apiVersion,
        kind: component.kind,
        metadata: { ...metadata, annotations },
        spec: component.spec,
      });
    } catch (err) {
      logger.warn(
        `Failed to update release lines of component ${namespaceName}/${componentName} in the catalog; the next sync updates it: ${err}`,
      );
    }
  };

  router.post('/release-lines', requireAuth, async (req, res) => {
    const { componentName, namespaceName, releaseLine } = req.body;

    if (!componentName || !namespaceName || !releaseLine?.metadata?.name) {
      throw new InputError(
        'componentName, namespaceName and releaseLine.metadata.name are required in request body',
      );
    }
    const reservedNameError = reservedReleaseLineNameError(
      releaseLine.metadata.name,
    );
    if (reservedNameError) {
      throw new InputError(reservedNameError);
    }

    const userToken = getUserTokenFromRequest(req);

    const created = await componentInfoService.createReleaseLine(
      namespaceName as string,
      componentName as string,
      releaseLine,
      userToken,
    );
    await insertReleaseLineEntity(
      namespaceName,
      componentName,
      created,
      userToken,
    );
    await markComponentReleaseLines(namespaceName, componentName, true);
    res.status(201).json({ success: true, data: created });
  });

  router.get('/release-line', async (req, res) => {
    const { componentName, namespaceName, releaseLineName } = req.query;

    if (!componentName || !namespaceName || !releaseLineName) {
      throw new InputError(
        'componentName, namespaceName and releaseLineName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const releaseLine = await componentInfoService.fetchReleaseLine(
      namespaceName as string,
      componentName as string,
      releaseLineName as string,
      userToken,
    );
    res.json({ success: true, data: releaseLine });
  });

  router.put('/release-line', requireAuth, async (req, res) => {
    const { componentName, namespaceName, releaseLineName, releaseLine } =
      req.body;

    if (!componentName || !namespaceName || !releaseLineName || !releaseLine) {
      throw new InputError(
        'componentName, namespaceName, releaseLineName and releaseLine are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const updated = await componentInfoService.updateReleaseLine(
      namespaceName as string,
      componentName as string,
      releaseLineName as string,
      releaseLine,
      userToken,
    );
    await insertReleaseLineEntity(
      namespaceName,
      componentName,
      updated,
      userToken,
    );
    res.json({ success: true, data: updated });
  });

  router.delete('/release-line', requireAuth, async (req, res) => {
    const { componentName, namespaceName, releaseLineName } = req.query;

    if (!componentName || !namespaceName || !releaseLineName) {
      throw new InputError(
        'componentName, namespaceName and releaseLineName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    await componentInfoService.deleteReleaseLine(
      namespaceName as string,
      componentName as string,
      releaseLineName as string,
      userToken,
    );
    try {
      await immediateCatalog.removeEntity(
        `releaseline:${namespaceName}/${releaseLineName}`,
      );
    } catch (err) {
      logger.warn(
        `Failed to remove release line ${namespaceName}/${releaseLineName} from the catalog; the next sync removes it: ${err}`,
      );
    }
    const remaining = await componentInfoService
      .fetchReleaseLines(
        namespaceName as string,
        componentName as string,
        userToken,
      )
      .catch(() => undefined);
    if (remaining) {
      await markComponentReleaseLines(
        namespaceName as string,
        componentName as string,
        remaining.some(line => !line.isMain && line.name !== releaseLineName),
      );
    }
    res.json({ success: true });
  });

  router.post('/release-line-builds', requireAuth, async (req, res) => {
    const { componentName, namespaceName, releaseLine } = req.body;

    if (!componentName || !namespaceName || !releaseLine) {
      throw new InputError(
        'componentName, namespaceName and releaseLine are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const run = await componentInfoService.triggerReleaseLineBuild(
      namespaceName as string,
      componentName as string,
      releaseLine as string,
      userToken,
    );
    res.json({ success: true, data: run });
  });

  router.get('/resource-release-bindings', async (req, res) => {
    const { resourceName, projectName, namespaceName } = req.query;

    if (!resourceName || !projectName || !namespaceName) {
      throw new InputError(
        'resourceName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const rawBindings =
      await environmentInfoService.fetchResourceReleaseBindings(
        {
          resourceName: resourceName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
        },
        userToken,
      );
    const items = ((rawBindings as any)?.items ?? []).map((binding: any) =>
      transformResourceReleaseBinding(binding),
    );
    res.json({ success: true, data: { items } });
  });

  router.put(
    '/update-resource-release-binding',
    requireAuth,
    async (req, res) => {
      const {
        resourceName,
        projectName,
        namespaceName,
        environment,
        releaseName,
        retainPolicy,
        resourceTypeEnvironmentConfigs,
      } = req.body;

      if (
        !resourceName ||
        !projectName ||
        !namespaceName ||
        !environment ||
        !releaseName
      ) {
        throw new InputError(
          'resourceName, projectName, namespaceName, environment and releaseName are required in request body',
        );
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await environmentInfoService.updateResourceReleaseBinding(
          {
            resourceName: resourceName as string,
            projectName: projectName as string,
            namespaceName: namespaceName as string,
            environment: environment as string,
            releaseName: releaseName as string,
            retainPolicy,
            resourceTypeEnvironmentConfigs,
          },
          userToken,
        ),
      );
    },
  );

  router.delete(
    '/delete-resource-release-binding',
    requireAuth,
    async (req, res) => {
      const { resourceName, projectName, namespaceName, environment } =
        req.body;

      if (!resourceName || !projectName || !namespaceName || !environment) {
        throw new InputError(
          'resourceName, projectName, namespaceName and environment are required in request body',
        );
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await environmentInfoService.deleteResourceReleaseBinding(
          {
            resourceName: resourceName as string,
            projectName: projectName as string,
            namespaceName: namespaceName as string,
            environment: environment as string,
          },
          userToken,
        ),
      );
    },
  );

  router.get('/resource-environment-info', async (req, res) => {
    const { resourceName, projectName, namespaceName } = req.query;

    if (!resourceName || !projectName || !namespaceName) {
      throw new InputError(
        'resourceName, projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.fetchResourceEnvironmentInfo(
        {
          resourceName: resourceName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
        },
        userToken,
      ),
    );
  });

  // ---------------------------------------------------------------------------
  // Endpoints
  // ---------------------------------------------------------------------------

  const requireEndpointQuery = (query: Record<string, unknown>) => {
    const { endpointName, projectName, namespaceName } = query;
    if (!endpointName || !projectName || !namespaceName) {
      throw new InputError(
        'endpointName, projectName and namespaceName are required query parameters',
      );
    }
    return {
      endpointName: endpointName as string,
      projectName: projectName as string,
      namespaceName: namespaceName as string,
    };
  };

  router.get('/endpoint-environment-info', async (req, res) => {
    res.json(
      await environmentInfoService.fetchEndpointEnvironmentInfo(
        requireEndpointQuery(req.query),
        getUserTokenFromRequest(req),
      ),
    );
  });

  // Deploy, promote or save overrides: updates the binding pinned to the
  // environment, or creates one. Omitted fields are left as they are.
  router.put(
    '/update-endpoint-release-binding',
    requireAuth,
    async (req, res) => {
      const {
        endpointName,
        projectName,
        namespaceName,
        environment,
        releaseName,
        endpointTypeEnvironmentConfigs,
      } = req.body;

      if (!endpointName || !projectName || !namespaceName || !environment) {
        throw new InputError(
          'endpointName, projectName, namespaceName and environment are required in request body',
        );
      }

      res.json(
        await environmentInfoService.updateEndpointReleaseBinding(
          {
            endpointName,
            projectName,
            namespaceName,
            environment,
            releaseName,
            endpointTypeEnvironmentConfigs,
          },
          getUserTokenFromRequest(req),
        ),
      );
    },
  );

  router.delete(
    '/delete-endpoint-release-binding',
    requireAuth,
    async (req, res) => {
      const { endpointName, projectName, namespaceName, environment } =
        req.body;

      if (!endpointName || !projectName || !namespaceName || !environment) {
        throw new InputError(
          'endpointName, projectName, namespaceName and environment are required in request body',
        );
      }

      res.json(
        await environmentInfoService.deleteEndpointReleaseBinding(
          { endpointName, projectName, namespaceName, environment },
          getUserTokenFromRequest(req),
        ),
      );
    },
  );

  router.get('/endpoint-release', async (req, res) => {
    const { namespaceName, releaseName } = req.query;
    if (!namespaceName || !releaseName) {
      throw new InputError(
        'namespaceName and releaseName are required query parameters',
      );
    }
    res.json(
      await endpointInfoService.fetchEndpointRelease(
        namespaceName as string,
        releaseName as string,
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.get('/endpoint-release-schema', async (req, res) => {
    const { namespaceName, releaseName } = req.query;
    if (!namespaceName || !releaseName) {
      throw new InputError(
        'namespaceName and releaseName are required query parameters',
      );
    }
    res.json(
      await endpointInfoService.fetchEndpointReleaseSchema(
        namespaceName as string,
        releaseName as string,
        getUserTokenFromRequest(req),
      ),
    );
  });

  // The parameters schema of an (Cluster)EndpointType, for the configure
  // page's Endpoint parameters form.
  router.get('/endpoint-type-schema', async (req, res) => {
    const { namespaceName, etName } = req.query;
    if (!namespaceName || !etName) {
      throw new InputError(
        'namespaceName and etName are required query parameters',
      );
    }
    res.json(
      await endpointInfoService.fetchEndpointTypeSchema(
        namespaceName as string,
        etName as string,
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.get('/cluster-endpoint-type-schema', async (req, res) => {
    const { cetName } = req.query;
    if (!cetName) {
      throw new InputError('cetName is a required query parameter');
    }
    res.json(
      await endpointInfoService.fetchClusterEndpointTypeSchema(
        cetName as string,
        getUserTokenFromRequest(req),
      ),
    );
  });

  // The Endpoints a component owns, managed from its configure page: those of
  // its main line, or of the release line named by releaseLine.
  const requireComponentRef = (source: Record<string, unknown>) => {
    const { componentName, projectName, namespaceName, releaseLine } = source;
    if (!componentName || !projectName || !namespaceName) {
      throw new InputError(
        'componentName, projectName and namespaceName are required',
      );
    }
    return {
      componentName: componentName as string,
      projectName: projectName as string,
      namespaceName: namespaceName as string,
      releaseLine:
        typeof releaseLine === 'string'
          ? toStoredReleaseLine(releaseLine)
          : undefined,
    };
  };

  router.get('/release-line-endpoint-drafts', async (req, res) => {
    const ref = requireComponentRef(req.query);
    if (!ref.releaseLine) {
      throw new InputError('releaseLine must name a release line');
    }
    res.json(
      await endpointInfoService.fetchReleaseLineEndpointDrafts(
        { ...ref, releaseLine: ref.releaseLine },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.get('/component-endpoints', async (req, res) => {
    const { componentTypeKind, componentTypeName } = req.query;
    if (!componentTypeName) {
      throw new InputError('componentTypeName is a required query parameter');
    }
    res.json(
      await endpointInfoService.fetchComponentEndpoints(
        {
          ...requireComponentRef(req.query),
          componentTypeKind:
            componentTypeKind === 'ClusterComponentType'
              ? 'ClusterComponentType'
              : 'ComponentType',
          componentTypeName: componentTypeName as string,
        },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.post('/component-endpoints', requireAuth, async (req, res) => {
    const {
      workloadEndpoint,
      typeKind,
      typeName,
      visibility,
      parameters,
      autoDeploy,
    } = req.body;
    if (!workloadEndpoint || !typeName || !Array.isArray(visibility)) {
      throw new InputError(
        'workloadEndpoint, typeName and visibility are required in request body',
      );
    }
    res.json(
      await endpointInfoService.createComponentEndpoint(
        {
          ...requireComponentRef(req.body),
          workloadEndpoint,
          typeKind:
            typeKind === 'ClusterEndpointType'
              ? 'ClusterEndpointType'
              : 'EndpointType',
          typeName,
          visibility,
          parameters,
          autoDeploy: autoDeploy === true,
        },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.put('/component-endpoints', requireAuth, async (req, res) => {
    const { endpointName, visibility, parameters, workloadEndpoint } = req.body;
    if (!endpointName || !Array.isArray(visibility)) {
      throw new InputError(
        'endpointName and visibility are required in request body',
      );
    }
    res.json(
      await endpointInfoService.updateComponentEndpoint(
        {
          ...requireComponentRef(req.body),
          endpointName,
          visibility,
          parameters,
          workloadEndpoint,
        },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.delete('/component-endpoints', requireAuth, async (req, res) => {
    const { endpointName } = req.body;
    if (!endpointName) {
      throw new InputError('endpointName is required in request body');
    }
    res.json(
      await endpointInfoService.deleteComponentEndpoint(
        { ...requireComponentRef(req.body), endpointName },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.post('/endpoint-backends', requireAuth, async (req, res) => {
    const { namespaceName, endpointName, component, workloadEndpoint, weight } =
      req.body;
    if (!namespaceName || !endpointName || !component || !workloadEndpoint) {
      throw new InputError(
        'namespaceName, endpointName, component and workloadEndpoint are required in request body',
      );
    }
    if (weight !== undefined && !isEndpointBackendWeight(weight)) {
      throw new InputError(ENDPOINT_BACKEND_WEIGHT_ERROR);
    }
    res.json(
      await endpointInfoService.addEndpointBackend(
        {
          namespaceName,
          endpointName,
          component,
          workloadEndpoint,
          releaseLine: requestReleaseLine(req),
          weight,
        },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.patch('/endpoint-backends', requireAuth, async (req, res) => {
    const { namespaceName, endpointName, backendName, weight } = req.body;
    if (!namespaceName || !endpointName || !backendName) {
      throw new InputError(
        'namespaceName, endpointName and backendName are required in request body',
      );
    }
    if (!isEndpointBackendWeight(weight)) {
      throw new InputError(ENDPOINT_BACKEND_WEIGHT_ERROR);
    }
    res.json(
      await endpointInfoService.updateEndpointBackendWeight(
        { namespaceName, endpointName, backendName, weight },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.delete('/endpoint-backends', requireAuth, async (req, res) => {
    const { namespaceName, endpointName, backendName } = req.body;
    if (!namespaceName || !endpointName || !backendName) {
      throw new InputError(
        'namespaceName, endpointName and backendName are required in request body',
      );
    }
    res.json(
      await endpointInfoService.removeEndpointBackend(
        { namespaceName, endpointName, backendName },
        getUserTokenFromRequest(req),
      ),
    );
  });

  router.get('/project-environment-info', async (req, res) => {
    const { projectName, namespaceName } = req.query;

    if (!projectName || !namespaceName) {
      throw new InputError(
        'projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.fetchProjectEnvironmentInfo(
        {
          projectName: projectName as string,
          namespaceName: namespaceName as string,
        },
        userToken,
      ),
    );
  });

  router.get('/project-release-bindings', async (req, res) => {
    const { projectName, namespaceName } = req.query;

    if (!projectName || !namespaceName) {
      throw new InputError(
        'projectName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const rawBindings =
      await environmentInfoService.fetchProjectReleaseBindings(
        {
          projectName: projectName as string,
          namespaceName: namespaceName as string,
        },
        userToken,
      );
    const items = ((rawBindings as any)?.items ?? []).map((binding: any) =>
      transformProjectReleaseBinding(binding),
    );
    res.json({ success: true, data: { items } });
  });

  router.put(
    '/update-project-release-binding',
    requireAuth,
    async (req, res) => {
      const {
        projectName,
        namespaceName,
        environment,
        releaseName,
        environmentConfigs,
      } = req.body;

      if (!projectName || !namespaceName || !environment || !releaseName) {
        throw new InputError(
          'projectName, namespaceName, environment and releaseName are required in request body',
        );
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await environmentInfoService.updateProjectReleaseBinding(
          {
            projectName: projectName as string,
            namespaceName: namespaceName as string,
            environment: environment as string,
            releaseName: releaseName as string,
            environmentConfigs,
          },
          userToken,
        ),
      );
    },
  );

  // Endpoint for fetching a frozen schema section snapshotted on a
  // ProjectRelease. Pinned-release flows (the override wizard) use this so
  // form validation matches what the release was actually cut against, not
  // the live (Cluster)ProjectType which may have drifted.
  router.get('/project-release-schema', async (req, res) => {
    const { namespaceName, releaseName, section } = req.query;
    const allowedSections: ProjectReleaseSchemaSection[] = [
      'parameters',
      'environmentConfigs',
    ];

    if (!namespaceName || !releaseName) {
      throw new InputError(
        'namespaceName and releaseName are required query parameters',
      );
    }
    if (
      !section ||
      !allowedSections.includes(section as ProjectReleaseSchemaSection)
    ) {
      throw new InputError(
        `section must be one of: ${allowedSections.join(', ')}`,
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await projectReleaseInfoService.fetchProjectReleaseSchema(
        namespaceName as string,
        releaseName as string,
        section as ProjectReleaseSchemaSection,
        userToken,
      ),
    );
  });

  router.get('/release-binding-revisions', async (req, res) => {
    const { namespaceName, componentName, environment, bindingName } =
      req.query;

    if (!namespaceName || !componentName || !environment) {
      throw new InputError(
        'namespaceName, componentName and environment are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await releaseBindingRevisionService.listRevisions(
        {
          namespaceName: namespaceName as string,
          componentName: componentName as string,
          environment: environment as string,
          ...(typeof bindingName === 'string' && bindingName
            ? { bindingName }
            : {}),
        },
        userToken,
      ),
    );
  });

  router.post('/rollback-release-binding', requireAuth, async (req, res) => {
    const {
      namespaceName,
      bindingName,
      revision,
      dryRun,
      message,
      expectedBindingGeneration,
    } = req.body;

    if (!namespaceName || !bindingName) {
      throw new InputError(
        'namespaceName and bindingName are required in request body',
      );
    }
    if (!Number.isInteger(revision) || revision < 1) {
      throw new InputError('revision must be a positive integer');
    }
    if (dryRun !== undefined && typeof dryRun !== 'boolean') {
      throw new InputError('dryRun must be a boolean');
    }
    const rollbackMessage = parseRollbackMessage(message);
    const expectedGeneration = parseExpectedBindingGeneration(
      expectedBindingGeneration,
    );

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await releaseBindingRevisionService.rollback(
        {
          namespaceName: namespaceName as string,
          bindingName: bindingName as string,
          revision,
          dryRun: dryRun ?? false,
          message: rollbackMessage,
          expectedBindingGeneration: expectedGeneration,
        },
        userToken,
      ),
    );
  });

  router.post(
    '/delete-release-binding-revision',
    requireAuth,
    async (req, res) => {
      const { namespaceName, bindingName, revisionName, dryRun } = req.body;

      if (!namespaceName || !bindingName || !revisionName) {
        throw new InputError(
          'namespaceName, bindingName and revisionName are required in request body',
        );
      }
      if (dryRun !== undefined && typeof dryRun !== 'boolean') {
        throw new InputError('dryRun must be a boolean');
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await releaseBindingRevisionService.deleteRevision(
          {
            namespaceName: namespaceName as string,
            bindingName: bindingName as string,
            revisionName: revisionName as string,
            dryRun: dryRun ?? false,
          },
          userToken,
        ),
      );
    },
  );

  router.get('/resource-release-binding-revisions', async (req, res) => {
    const { namespaceName, resourceName, environment, bindingName } = req.query;

    if (!namespaceName || !resourceName || !environment) {
      throw new InputError(
        'namespaceName, resourceName and environment are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await releaseBindingRevisionService.listResourceRevisions(
        {
          namespaceName: namespaceName as string,
          resourceName: resourceName as string,
          environment: environment as string,
          ...(typeof bindingName === 'string' && bindingName
            ? { bindingName }
            : {}),
        },
        userToken,
      ),
    );
  });

  router.post(
    '/rollback-resource-release-binding',
    requireAuth,
    async (req, res) => {
      const {
        namespaceName,
        bindingName,
        revision,
        dryRun,
        message,
        expectedBindingGeneration,
      } = req.body;

      if (!namespaceName || !bindingName) {
        throw new InputError(
          'namespaceName and bindingName are required in request body',
        );
      }
      if (!Number.isInteger(revision) || revision < 1) {
        throw new InputError('revision must be a positive integer');
      }
      if (dryRun !== undefined && typeof dryRun !== 'boolean') {
        throw new InputError('dryRun must be a boolean');
      }
      const rollbackMessage = parseRollbackMessage(message);
      const expectedGeneration = parseExpectedBindingGeneration(
        expectedBindingGeneration,
      );

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await releaseBindingRevisionService.rollbackResource(
          {
            namespaceName: namespaceName as string,
            bindingName: bindingName as string,
            revision,
            dryRun: dryRun ?? false,
            message: rollbackMessage,
            expectedBindingGeneration: expectedGeneration,
          },
          userToken,
        ),
      );
    },
  );

  router.post(
    '/delete-resource-release-binding-revision',
    requireAuth,
    async (req, res) => {
      const { namespaceName, bindingName, revisionName, dryRun } = req.body;

      if (!namespaceName || !bindingName || !revisionName) {
        throw new InputError(
          'namespaceName, bindingName and revisionName are required in request body',
        );
      }
      if (dryRun !== undefined && typeof dryRun !== 'boolean') {
        throw new InputError('dryRun must be a boolean');
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await releaseBindingRevisionService.deleteResourceRevision(
          {
            namespaceName: namespaceName as string,
            bindingName: bindingName as string,
            revisionName: revisionName as string,
            dryRun: dryRun ?? false,
          },
          userToken,
        ),
      );
    },
  );

  router.get('/project-release-binding-revisions', async (req, res) => {
    const { namespaceName, projectName, environment, bindingName } = req.query;

    if (!namespaceName || !projectName || !environment) {
      throw new InputError(
        'namespaceName, projectName and environment are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await releaseBindingRevisionService.listProjectRevisions(
        {
          namespaceName: namespaceName as string,
          projectName: projectName as string,
          environment: environment as string,
          ...(typeof bindingName === 'string' && bindingName
            ? { bindingName }
            : {}),
        },
        userToken,
      ),
    );
  });

  router.post(
    '/rollback-project-release-binding',
    requireAuth,
    async (req, res) => {
      const {
        namespaceName,
        bindingName,
        revision,
        dryRun,
        message,
        expectedBindingGeneration,
      } = req.body;

      if (!namespaceName || !bindingName) {
        throw new InputError(
          'namespaceName and bindingName are required in request body',
        );
      }
      if (!Number.isInteger(revision) || revision < 1) {
        throw new InputError('revision must be a positive integer');
      }
      if (dryRun !== undefined && typeof dryRun !== 'boolean') {
        throw new InputError('dryRun must be a boolean');
      }
      const rollbackMessage = parseRollbackMessage(message);
      const expectedGeneration = parseExpectedBindingGeneration(
        expectedBindingGeneration,
      );

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await releaseBindingRevisionService.rollbackProject(
          {
            namespaceName: namespaceName as string,
            bindingName: bindingName as string,
            revision,
            dryRun: dryRun ?? false,
            message: rollbackMessage,
            expectedBindingGeneration: expectedGeneration,
          },
          userToken,
        ),
      );
    },
  );

  router.post(
    '/delete-project-release-binding-revision',
    requireAuth,
    async (req, res) => {
      const { namespaceName, bindingName, revisionName, dryRun } = req.body;

      if (!namespaceName || !bindingName || !revisionName) {
        throw new InputError(
          'namespaceName, bindingName and revisionName are required in request body',
        );
      }
      if (dryRun !== undefined && typeof dryRun !== 'boolean') {
        throw new InputError('dryRun must be a boolean');
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await releaseBindingRevisionService.deleteProjectRevision(
          {
            namespaceName: namespaceName as string,
            bindingName: bindingName as string,
            revisionName: revisionName as string,
            dryRun: dryRun ?? false,
          },
          userToken,
        ),
      );
    },
  );

  // The revision history limit of a binding: how many old revisions it
  // keeps for rollback. kind selects a Component's ReleaseBinding (the
  // default), a Resource's or a Project's.
  router.get('/binding-revision-history-limit', async (req, res) => {
    const { namespaceName, bindingName, kind } = req.query;

    if (!namespaceName || !bindingName) {
      throw new InputError(
        'namespaceName and bindingName are required query parameters',
      );
    }
    const request = {
      namespaceName: namespaceName as string,
      bindingName: bindingName as string,
    };
    const userToken = getUserTokenFromRequest(req);

    const get = {
      component: releaseBindingRevisionService.getHistoryLimit,
      resource: releaseBindingRevisionService.getResourceHistoryLimit,
      project: releaseBindingRevisionService.getProjectHistoryLimit,
    }[parseBindingKind(kind)];
    res.json(await get.call(releaseBindingRevisionService, request, userToken));
  });

  router.put(
    '/binding-revision-history-limit',
    requireAuth,
    async (req, res) => {
      const { namespaceName, bindingName, kind, limit } = req.body;

      if (!namespaceName || !bindingName) {
        throw new InputError(
          'namespaceName and bindingName are required in request body',
        );
      }
      if (limit === undefined) {
        throw new InputError(
          'limit is required in request body; send null to clear it',
        );
      }
      const request = {
        namespaceName: namespaceName as string,
        bindingName: bindingName as string,
        limit: parseHistoryLimit(limit),
      };
      const userToken = getUserTokenFromRequest(req);

      const set = {
        component: releaseBindingRevisionService.setHistoryLimit,
        resource: releaseBindingRevisionService.setResourceHistoryLimit,
        project: releaseBindingRevisionService.setProjectHistoryLimit,
      }[parseBindingKind(kind)];
      res.json(
        await set.call(releaseBindingRevisionService, request, userToken),
      );
    },
  );

  router.get('/component-releases', async (req, res) => {
    const { componentName, namespaceName } = req.query;

    if (!componentName || !namespaceName) {
      throw new InputError(
        'componentName and namespaceName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    const rawReleases = await environmentInfoService.listComponentReleases(
      {
        componentName: componentName as string,
        namespaceName: namespaceName as string,
      },
      userToken,
    );
    const items = (rawReleases as any)?.items ?? [];
    res.json({ success: true, data: { items } });
  });

  router.put('/update-release-binding', requireAuth, async (req, res) => {
    const {
      componentName,
      projectName,
      namespaceName,
      environment,
      componentTypeEnvironmentConfigs,
      traitEnvironmentConfigs,
      workloadOverrides,
      releaseName,
      sourceEnvironment,
    } = req.body;

    if (
      !componentName ||
      !projectName ||
      !namespaceName ||
      !environment ||
      !releaseName
    ) {
      throw new InputError(
        'componentName, projectName, namespaceName, environment and releaseName are required in request body',
      );
    }
    if (
      sourceEnvironment !== undefined &&
      typeof sourceEnvironment !== 'string'
    ) {
      throw new InputError('sourceEnvironment must be a string');
    }

    const userToken = getUserTokenFromRequest(req);
    const owner = {
      componentName: componentName as string,
      projectName: projectName as string,
      namespaceName: namespaceName as string,
      releaseLine: requestReleaseLine(req),
    };

    // A promotion takes the line's Endpoints along with the release each has
    // in the source environment, so every one must be deployed there. Check
    // before the component moves: a rejected promotion (409) changes nothing,
    // and one that can't be checked doesn't go ahead either.
    if (sourceEnvironment) {
      await componentEndpointFollowService.checkPromotion(
        {
          ...owner,
          environment: environment as string,
          sourceEnvironment,
        },
        userToken,
      );
    }

    const binding = await environmentInfoService.updateReleaseBinding(
      {
        ...owner,
        environment: environment as string,
        componentTypeEnvironmentConfigs,
        traitEnvironmentConfigs,
        workloadOverrides,
        releaseName: releaseName as string,
      },
      userToken,
    );
    // The component's Endpoints follow it: a promotion (from
    // sourceEnvironment) moves the release each has there, and a deploy
    // binds each one's latest release.
    const endpoints = await followEndpoints(() =>
      componentEndpointFollowService.follow(
        {
          ...owner,
          environment: environment as string,
          action: sourceEnvironment ? 'promote' : 'deploy',
          sourceEnvironment,
        },
        userToken,
      ),
    );
    res.json({ ...binding, endpoints });
  });

  router.patch('/patch-release-binding', requireAuth, async (req, res) => {
    const {
      componentName,
      projectName,
      namespaceName,
      environment,
      componentTypeEnvironmentConfigs,
      traitEnvironmentConfigs,
      workloadOverrides,
      releaseName,
    } = req.body;

    if (!componentName || !projectName || !namespaceName || !environment) {
      throw new InputError(
        'componentName, projectName, namespaceName and environment are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.patchReleaseBindingOverrides(
        {
          componentName: componentName as string,
          projectName: projectName as string,
          namespaceName: namespaceName as string,
          releaseLine: requestReleaseLine(req),
          environment: environment as string,
          componentTypeEnvironmentConfigs: componentTypeEnvironmentConfigs,
          traitEnvironmentConfigs: traitEnvironmentConfigs,
          workloadOverrides: workloadOverrides,
          releaseName: releaseName as string | undefined,
        },
        userToken,
      ),
    );
  });

  router.get('/resourcetree', async (req, res) => {
    const { namespaceName, releaseBindingName } = req.query;

    if (!namespaceName || !releaseBindingName) {
      throw new InputError(
        'namespaceName and releaseBindingName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.fetchResourceTree(
        {
          namespaceName: namespaceName as string,
          releaseBindingName: releaseBindingName as string,
        },
        userToken,
      ),
    );
  });

  router.get('/resource-events', requireAuth, async (req, res) => {
    const { namespaceName, releaseBindingName, group, version, kind, name } =
      req.query;

    if (
      !namespaceName ||
      !releaseBindingName ||
      group === undefined ||
      group === null ||
      !version ||
      !kind ||
      !name
    ) {
      throw new InputError(
        'namespaceName, releaseBindingName, group, version, kind and name are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.fetchResourceEvents(
        {
          namespaceName: namespaceName as string,
          releaseBindingName: releaseBindingName as string,
          group: group as string,
          version: version as string,
          kind: kind as string,
          name: name as string,
        },
        userToken,
      ),
    );
  });

  router.get('/endpoint-resourcetree', async (req, res) => {
    const { namespaceName, endpointReleaseBindingName } = req.query;

    if (!namespaceName || !endpointReleaseBindingName) {
      throw new InputError(
        'namespaceName and endpointReleaseBindingName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.fetchEndpointResourceTree(
        {
          namespaceName: namespaceName as string,
          endpointReleaseBindingName: endpointReleaseBindingName as string,
        },
        userToken,
      ),
    );
  });

  router.get('/endpoint-resource-events', requireAuth, async (req, res) => {
    const {
      namespaceName,
      endpointReleaseBindingName,
      group,
      version,
      kind,
      name,
    } = req.query;

    if (
      !namespaceName ||
      !endpointReleaseBindingName ||
      group === undefined ||
      group === null ||
      !version ||
      !kind ||
      !name
    ) {
      throw new InputError(
        'namespaceName, endpointReleaseBindingName, group, version, kind and name are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await environmentInfoService.fetchEndpointResourceEvents(
        {
          namespaceName: namespaceName as string,
          endpointReleaseBindingName: endpointReleaseBindingName as string,
          group: group as string,
          version: version as string,
          kind: kind as string,
          name: name as string,
        },
        userToken,
      ),
    );
  });

  router.get('/pod-logs', requireAuth, async (req, res) => {
    const { namespaceName, releaseBindingName, podName, sinceSeconds } =
      req.query;
    if (!namespaceName || !releaseBindingName || !podName) {
      throw new InputError(
        'namespaceName, releaseBindingName and podName are required query parameters',
      );
    }
    const userToken = getUserTokenFromRequest(req);
    let sinceSecondsValue: number | undefined;
    if (sinceSeconds !== undefined) {
      const parsed = Number(sinceSeconds);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new InputError('sinceSeconds must be a non-negative number');
      }
      sinceSecondsValue = Math.floor(parsed);
    }
    res.json(
      await environmentInfoService.fetchPodLogs(
        {
          namespaceName: namespaceName as string,
          releaseBindingName: releaseBindingName as string,
          podName: podName as string,
          sinceSeconds: sinceSecondsValue,
        },
        userToken,
      ),
    );
  });

  // Endpoint for listing secret references
  router.get('/secret-references', async (req, res) => {
    const { namespaceName } = req.query;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await secretReferencesInfoService.fetchSecretReferences(
        namespaceName as string,
        userToken,
      ),
    );
  });

  // =====================
  // Secrets Endpoints
  // =====================

  const SUPPORTED_SECRET_TYPES = [
    'Opaque',
    'kubernetes.io/basic-auth',
    'kubernetes.io/ssh-auth',
    'kubernetes.io/dockerconfigjson',
    'kubernetes.io/tls',
  ] as const;

  const SUPPORTED_PLANE_KINDS = [
    'WorkflowPlane',
    'ClusterWorkflowPlane',
    'DataPlane',
    'ClusterDataPlane',
    'ObservabilityPlane',
    'ClusterObservabilityPlane',
  ] as const;

  // List secrets in a namespace (filtered SecretReferences with spec.targetPlane set)
  router.get('/secrets', async (req, res) => {
    const { namespaceName } = req.query;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await secretsService.listSecrets(namespaceName as string, userToken),
    );
  });

  // Get a single secret by name
  router.get('/secrets/:secretName', async (req, res) => {
    const { namespaceName } = req.query;
    const { secretName } = req.params;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await secretsService.getSecret(
        namespaceName as string,
        secretName,
        userToken,
      ),
    );
  });

  // Create a new secret
  router.post('/secrets', requireAuth, async (req, res) => {
    const { namespaceName } = req.query;
    const { secretName, secretType, targetPlane, data, labels } =
      req.body ?? {};

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }
    if (!secretName || !secretType || !targetPlane || !data) {
      throw new InputError(
        'secretName, secretType, targetPlane, and data are required in the request body',
      );
    }
    if (!SUPPORTED_SECRET_TYPES.includes(secretType)) {
      throw new InputError(
        `secretType must be one of: ${SUPPORTED_SECRET_TYPES.join(', ')}`,
      );
    }
    if (!targetPlane.kind || !targetPlane.name) {
      throw new InputError(
        'targetPlane.kind and targetPlane.name are required',
      );
    }
    if (!SUPPORTED_PLANE_KINDS.includes(targetPlane.kind)) {
      throw new InputError(
        `targetPlane.kind must be one of: ${SUPPORTED_PLANE_KINDS.join(', ')}`,
      );
    }
    if (typeof data !== 'object' || Array.isArray(data)) {
      throw new InputError(
        'data must be an object of string keys to string values',
      );
    }
    for (const [key, value] of Object.entries(data)) {
      if (typeof value !== 'string') {
        throw new InputError(
          `data.${key} must be a string (got ${
            value === null ? 'null' : typeof value
          })`,
        );
      }
    }
    if (labels !== undefined) {
      if (
        typeof labels !== 'object' ||
        labels === null ||
        Array.isArray(labels)
      ) {
        throw new InputError(
          'labels must be an object of string keys to string values',
        );
      }
      for (const [key, value] of Object.entries(labels)) {
        if (typeof value !== 'string') {
          throw new InputError(`labels.${key} must be a string`);
        }
      }
    }

    const userToken = getUserTokenFromRequest(req);

    res.status(201).json(
      await secretsService.createSecret(
        namespaceName as string,
        {
          secretName,
          secretType,
          targetPlane,
          data,
          ...(labels !== undefined ? { labels } : {}),
        },
        userToken,
      ),
    );
  });

  // Update an existing secret (replace its data)
  router.put('/secrets/:secretName', requireAuth, async (req, res) => {
    const { namespaceName } = req.query;
    const { secretName } = req.params;
    const { data, labels } = req.body ?? {};

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new InputError(
        'data must be an object of string keys to string values',
      );
    }
    for (const [key, value] of Object.entries(data)) {
      if (typeof value !== 'string') {
        throw new InputError(
          `data.${key} must be a string (got ${
            value === null ? 'null' : typeof value
          })`,
        );
      }
    }
    if (labels !== undefined) {
      if (
        typeof labels !== 'object' ||
        labels === null ||
        Array.isArray(labels)
      ) {
        throw new InputError(
          'labels must be an object of string keys to string values',
        );
      }
      for (const [key, value] of Object.entries(labels)) {
        if (typeof value !== 'string') {
          throw new InputError(`labels.${key} must be a string`);
        }
      }
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await secretsService.updateSecret(
        namespaceName as string,
        secretName,
        { data, ...(labels !== undefined ? { labels } : {}) },
        userToken,
      ),
    );
  });

  // Delete a secret
  router.delete('/secrets/:secretName', requireAuth, async (req, res) => {
    const { namespaceName } = req.query;
    const { secretName } = req.params;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    await secretsService.deleteSecret(
      namespaceName as string,
      secretName,
      userToken,
    );

    res.status(204).send();
  });

  // =====================
  // Authorization Endpoints
  // =====================

  // Actions
  router.get('/authz/actions', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.listActions(userToken));
  });

  // User Types
  router.get('/user-types', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.listUserTypes(userToken));
  });

  // =====================
  // Cluster & Namespace Scoped Authorization Endpoints
  // =====================

  // Cluster Roles
  router.get('/clusterroles', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.listClusterRoles(userToken));
  });

  router.get('/clusterroles/:name', async (req, res) => {
    const { name } = req.params;
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.getClusterRole(name, userToken));
  });

  router.post('/clusterroles', requireAuth, async (req, res) => {
    const role = req.body;
    if (!role || !role.name || !role.actions) {
      throw new InputError('Cluster role must have name and actions fields');
    }
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.createClusterRole(role, userToken));
  });

  router.put('/clusterroles/:name', requireAuth, async (req, res) => {
    const { name } = req.params;
    const role = req.body;
    if (!role || !role.actions) {
      throw new InputError('Request body must have actions field');
    }
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.updateClusterRole(name, role, userToken));
  });

  router.delete('/clusterroles/:name', requireAuth, async (req, res) => {
    const { name } = req.params;
    const userToken = getUserTokenFromRequest(req);
    await authzService.deleteClusterRole(name, userToken);
    res.status(204).send();
  });

  // Namespace Roles
  router.get('/namespaces/:namespace/roles', async (req, res) => {
    const { namespace } = req.params;
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.listNamespaceRoles(namespace, userToken));
  });

  router.get('/namespaces/:namespace/roles/:name', async (req, res) => {
    const { namespace, name } = req.params;
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.getNamespaceRole(namespace, name, userToken));
  });

  router.post('/namespaces/:namespace/roles', requireAuth, async (req, res) => {
    const { namespace } = req.params;
    const role = req.body;
    if (!role || !role.name || !role.actions) {
      throw new InputError('Namespace role must have name and actions fields');
    }
    const userToken = getUserTokenFromRequest(req);
    res.json(
      await authzService.createNamespaceRole({ ...role, namespace }, userToken),
    );
  });

  router.put(
    '/namespaces/:namespace/roles/:name',
    requireAuth,
    async (req, res) => {
      const { namespace, name } = req.params;
      const role = req.body;
      if (!role || !role.actions) {
        throw new InputError('Request body must have actions field');
      }
      const userToken = getUserTokenFromRequest(req);
      res.json(
        await authzService.updateNamespaceRole(
          namespace,
          name,
          role,
          userToken,
        ),
      );
    },
  );

  router.delete(
    '/namespaces/:namespace/roles/:name',
    requireAuth,
    async (req, res) => {
      const { namespace, name } = req.params;
      const userToken = getUserTokenFromRequest(req);
      await authzService.deleteNamespaceRole(namespace, name, userToken);
      res.status(204).send();
    },
  );

  // Cluster Role Bindings
  router.get('/clusterrolebindings', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);
    const filters = {
      roleName: req.query.roleName as string | undefined,
      claim: req.query.claim as string | undefined,
      value: req.query.value as string | undefined,
      effect: req.query.effect as 'allow' | 'deny' | undefined,
    };
    res.json(await authzService.listClusterRoleBindings(filters, userToken));
  });

  router.get('/clusterrolebindings/:name', async (req, res) => {
    const { name } = req.params;
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.getClusterRoleBinding(name, userToken));
  });

  router.post('/clusterrolebindings', requireAuth, async (req, res) => {
    const binding = req.body;
    if (!binding || !binding.roleMappings || !binding.entitlement) {
      throw new InputError(
        'Cluster role binding must have roleMappings and entitlement fields',
      );
    }
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.createClusterRoleBinding(binding, userToken));
  });

  router.put('/clusterrolebindings/:name', requireAuth, async (req, res) => {
    const { name } = req.params;
    const binding = req.body;
    if (!binding) {
      throw new InputError('Request body is required');
    }
    const userToken = getUserTokenFromRequest(req);
    res.json(
      await authzService.updateClusterRoleBinding(name, binding, userToken),
    );
  });

  router.delete('/clusterrolebindings/:name', requireAuth, async (req, res) => {
    const { name } = req.params;
    const userToken = getUserTokenFromRequest(req);
    await authzService.deleteClusterRoleBinding(name, userToken);
    res.status(204).send();
  });

  // Namespace Role Bindings
  router.get('/namespaces/:namespace/rolebindings', async (req, res) => {
    const { namespace } = req.params;
    const userToken = getUserTokenFromRequest(req);
    const filters = {
      roleName: req.query.roleName as string | undefined,
      roleNamespace: req.query.roleNamespace as string | undefined,
      claim: req.query.claim as string | undefined,
      value: req.query.value as string | undefined,
      effect: req.query.effect as 'allow' | 'deny' | undefined,
    };
    res.json(
      await authzService.listNamespaceRoleBindings(
        namespace,
        filters,
        userToken,
      ),
    );
  });

  router.get('/namespaces/:namespace/rolebindings/:name', async (req, res) => {
    const { namespace, name } = req.params;
    const userToken = getUserTokenFromRequest(req);
    res.json(
      await authzService.getNamespaceRoleBinding(namespace, name, userToken),
    );
  });

  router.post(
    '/namespaces/:namespace/rolebindings',
    requireAuth,
    async (req, res) => {
      const { namespace } = req.params;
      const binding = req.body;
      if (!binding || !binding.roleMappings || !binding.entitlement) {
        throw new InputError(
          'Namespace role binding must have roleMappings and entitlement fields',
        );
      }
      const userToken = getUserTokenFromRequest(req);
      res.json(
        await authzService.createNamespaceRoleBinding(
          { ...binding, namespace },
          userToken,
        ),
      );
    },
  );

  router.put(
    '/namespaces/:namespace/rolebindings/:name',
    requireAuth,
    async (req, res) => {
      const { namespace, name } = req.params;
      const binding = req.body;
      if (!binding) {
        throw new InputError('Request body is required');
      }
      const userToken = getUserTokenFromRequest(req);
      res.json(
        await authzService.updateNamespaceRoleBinding(
          namespace,
          name,
          binding,
          userToken,
        ),
      );
    },
  );

  router.delete(
    '/namespaces/:namespace/rolebindings/:name',
    requireAuth,
    async (req, res) => {
      const { namespace, name } = req.params;
      const userToken = getUserTokenFromRequest(req);
      await authzService.deleteNamespaceRoleBinding(namespace, name, userToken);
      res.status(204).send();
    },
  );

  // =====================
  // Role Binding Lookup & Force-Delete Endpoints
  // =====================

  // List all bindings for a cluster role (includes NS-level bindings referencing it)
  router.get('/clusterroles/:name/bindings', async (req, res) => {
    const { name } = req.params;
    const userToken = getUserTokenFromRequest(req);
    res.json(
      await authzService.listBindingsForRole(
        name,
        'cluster',
        undefined,
        userToken,
      ),
    );
  });

  // List all bindings for a namespace role
  router.get(
    '/namespaces/:namespace/roles/:name/bindings',
    async (req, res) => {
      const { namespace, name } = req.params;
      const userToken = getUserTokenFromRequest(req);
      res.json(
        await authzService.listBindingsForRole(
          name,
          'namespace',
          namespace,
          userToken,
        ),
      );
    },
  );

  // =====================
  // Hierarchy Data Endpoints (for Access Control autocomplete)
  // =====================

  // Namespaces
  router.get('/namespaces', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.listNamespaces(userToken));
  });

  // Projects (for a given namespace)
  router.get('/namespaces/:namespaceName/projects', async (req, res) => {
    const { namespaceName } = req.params;
    const userToken = getUserTokenFromRequest(req);
    res.json(await authzService.listProjects(namespaceName, userToken));
  });

  // Components (for a given namespace and project)
  router.get(
    '/namespaces/:namespaceName/projects/:projectName/components',
    async (req, res) => {
      const { namespaceName, projectName } = req.params;
      const userToken = getUserTokenFromRequest(req);
      res.json(
        await authzService.listComponents(
          namespaceName,
          projectName,
          userToken,
        ),
      );
    },
  );

  // Delete a component
  router.delete(
    '/namespaces/:namespaceName/projects/:projectName/components/:componentName',
    requireAuth,
    async (req, res) => {
      const { namespaceName, projectName, componentName } = req.params;
      const userToken = getUserTokenFromRequest(req);

      // Delete the component in OpenRiti (marks for deletion)
      await componentInfoService.deleteComponent(
        namespaceName,
        projectName,
        componentName,
        userToken,
      );

      logger.info(
        `Component ${componentName} marked for deletion in OpenChoreo`,
      );

      // Return 204 No Content - the frontend uses localStorage for immediate UI feedback
      // The next catalog sync will remove the entity from the catalog
      res.status(204).send();
    },
  );

  // Update project deployment pipeline
  router.put(
    '/namespaces/:namespaceName/projects/:projectName/deployment-pipeline',
    requireAuth,
    async (req, res) => {
      const { namespaceName, projectName } = req.params;
      const { deploymentPipelineName } = req.body as {
        deploymentPipelineName?: string;
      };

      if (
        typeof deploymentPipelineName !== 'string' ||
        deploymentPipelineName.trim().length === 0
      ) {
        throw new InputError('deploymentPipelineName is required');
      }

      const userToken = getUserTokenFromRequest(req);
      const result = await projectInfoService.updateProjectPipeline(
        namespaceName,
        projectName,
        deploymentPipelineName,
        userToken,
      );

      res.json(result);
    },
  );

  // Delete a project
  router.delete(
    '/namespaces/:namespaceName/projects/:projectName',
    requireAuth,
    async (req, res) => {
      const { namespaceName, projectName } = req.params;
      const userToken = getUserTokenFromRequest(req);
      await projectInfoService.deleteProject(
        namespaceName,
        projectName,
        userToken,
      );

      logger.info(`Project ${projectName} marked for deletion in OpenChoreo`);

      // Return 204 No Content - the frontend uses localStorage for immediate UI feedback
      // The next catalog sync will remove the entity from the catalog
      res.status(204).send();
    },
  );

  // Delete a namespace
  router.delete('/namespaces/:namespaceName', requireAuth, async (req, res) => {
    const { namespaceName } = req.params;
    const userToken = getUserTokenFromRequest(req);
    await authzService.deleteNamespace(namespaceName, userToken);

    logger.info(`Namespace ${namespaceName} marked for deletion in OpenChoreo`);

    res.status(204).send();
  });

  // === Custom Entity Annotations ===

  // Blocked annotation key prefixes (system-managed, not user-editable)
  const blockedAnnotationPrefixes = [
    'openchoreo.io/',
    'openriti.dev/',
    'backstage.io/managed-by-',
    'kubernetes.io/',
    'kubectl.kubernetes.io/',
  ];

  function isBlockedAnnotationKey(key: string): boolean {
    return blockedAnnotationPrefixes.some(prefix => key.startsWith(prefix));
  }

  // Get custom annotations for an entity
  router.get('/entity-annotations', async (req, res) => {
    const { entityRef } = req.query;

    if (!entityRef || typeof entityRef !== 'string') {
      throw new InputError('entityRef is a required query parameter');
    }

    const annotations = await annotationStore.getAnnotations(entityRef);

    res.json({ annotations });
  });

  // Update custom annotations for an entity
  router.patch('/entity-annotations', requireAuth, async (req, res) => {
    const { entityRef, annotations } = req.body;

    if (!entityRef || typeof entityRef !== 'string') {
      throw new InputError('entityRef is required in request body');
    }

    if (!annotations || typeof annotations !== 'object') {
      throw new InputError('annotations must be an object in request body');
    }

    // Validate annotation keys
    for (const key of Object.keys(annotations)) {
      if (isBlockedAnnotationKey(key)) {
        throw new InputError(
          `Annotation key "${key}" is system-managed and cannot be modified`,
        );
      }
    }

    await annotationStore.setAnnotations(
      entityRef,
      annotations as Record<string, string | null>,
    );

    // Trigger entity refresh so the processor re-applies annotations
    try {
      const credentials = await auth.getOwnServiceCredentials();
      await catalogService.refreshEntity(entityRef, { credentials });
    } catch (error) {
      logger.warn(
        `Failed to refresh entity ${entityRef} after annotation update: ${error}`,
      );
    }

    // Return the current annotations after update
    const updatedAnnotations = await annotationStore.getAnnotations(entityRef);

    res.json({ annotations: updatedAnnotations });
  });

  // DataPlane endpoints
  router.get('/dataplanes', async (req, res) => {
    const { namespaceName } = req.query;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await dataPlaneInfoService.listDataPlanes(
        namespaceName as string,
        userToken,
      ),
    );
  });

  router.get('/dataplanes/:dpName', async (req, res) => {
    const { dpName } = req.params;
    const { namespaceName } = req.query;

    if (!namespaceName) {
      throw new InputError('namespaceName is a required query parameter');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await dataPlaneInfoService.fetchDataPlaneDetails(
        {
          namespaceName: namespaceName as string,
          dataplaneName: dpName,
        },
        userToken,
      ),
    );
  });

  // ClusterDataPlane endpoints
  router.get('/cluster-dataplanes', async (req, res) => {
    const userToken = getUserTokenFromRequest(req);

    res.json(
      await clusterDataPlaneInfoService.listClusterDataPlanes(userToken),
    );
  });

  router.get('/cluster-dataplanes/:cdpName', async (req, res) => {
    const { cdpName } = req.params;
    const userToken = getUserTokenFromRequest(req);

    res.json(
      await clusterDataPlaneInfoService.fetchClusterDataPlaneDetails(
        { name: cdpName },
        userToken,
      ),
    );
  });

  // =====================
  // Platform Resource Definition Endpoints
  // =====================

  // Get full CRD definition for a platform resource
  router.get('/platform-resource/definition', async (req, res) => {
    const { kind, namespaceName, resourceName } = req.query;

    const isClusterScoped = CLUSTER_SCOPED_KINDS.includes(kind as any);

    if (!kind || !resourceName) {
      throw new InputError(
        'kind and resourceName are required query parameters',
      );
    }

    if (!isClusterScoped && !namespaceName) {
      throw new InputError(
        'namespaceName is required for namespace-scoped resources',
      );
    }

    if (!VALID_PLATFORM_RESOURCE_KINDS.includes(kind as any)) {
      throw new InputError(
        `kind must be one of: ${VALID_PLATFORM_RESOURCE_KINDS.join(', ')}`,
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await platformResourceService.getResourceDefinition(
        kind as PlatformResourceKind,
        (namespaceName as string) || '',
        resourceName as string,
        userToken,
      ),
    );
  });

  // Update (or create) a platform resource definition
  router.put('/platform-resource/definition', requireAuth, async (req, res) => {
    const { kind, namespaceName, resourceName } = req.query;
    const { resource } = req.body;

    const isClusterScoped = CLUSTER_SCOPED_KINDS.includes(kind as any);

    if (!kind || !resourceName) {
      throw new InputError(
        'kind and resourceName are required query parameters',
      );
    }

    if (!isClusterScoped && !namespaceName) {
      throw new InputError(
        'namespaceName is required for namespace-scoped resources',
      );
    }

    if (!VALID_PLATFORM_RESOURCE_KINDS.includes(kind as any)) {
      throw new InputError(
        `kind must be one of: ${VALID_PLATFORM_RESOURCE_KINDS.join(', ')}`,
      );
    }

    if (!resource || typeof resource !== 'object') {
      throw new InputError('resource object is required in request body');
    }

    const userToken = getUserTokenFromRequest(req);

    res.json(
      await platformResourceService.updateResourceDefinition(
        kind as PlatformResourceKind,
        (namespaceName as string) || '',
        resourceName as string,
        resource as Record<string, unknown>,
        userToken,
      ),
    );
  });

  // Delete a platform resource definition
  router.delete(
    '/platform-resource/definition',
    requireAuth,
    async (req, res) => {
      const { kind, namespaceName, resourceName } = req.query;

      const isClusterScoped = CLUSTER_SCOPED_KINDS.includes(kind as any);

      if (!kind || !resourceName) {
        throw new InputError(
          'kind and resourceName are required query parameters',
        );
      }

      if (!isClusterScoped && !namespaceName) {
        throw new InputError(
          'namespaceName is required for namespace-scoped resources',
        );
      }

      if (!VALID_PLATFORM_RESOURCE_KINDS.includes(kind as any)) {
        throw new InputError(
          `kind must be one of: ${VALID_PLATFORM_RESOURCE_KINDS.join(', ')}`,
        );
      }

      const userToken = getUserTokenFromRequest(req);

      res.json(
        await platformResourceService.deleteResourceDefinition(
          kind as PlatformResourceKind,
          (namespaceName as string) || '',
          resourceName as string,
          userToken,
        ),
      );
    },
  );

  // =====================
  // Component Exec Endpoint
  // =====================

  // Creates a short-lived session so the frontend can open a WebSocket to
  // /exec/ws?sessionId=<id> without needing custom headers (browsers cannot
  // set custom headers on native WebSocket connections).
  //
  // Auth flow:
  //   1. Frontend calls POST /exec/init  (HTTP, x-openchoreo-token forwarded)
  //   2. Backend enforces the user has component:exec permission for the target
  //      component + environment (per-environment ABAC) — so a direct API call
  //      cannot bypass the UI permission gate.
  //   3. Backend stores session → returns { sessionId, ttlSeconds }
  //   4. Frontend opens ws://…/exec/ws?sessionId=<id>
  //   5. WebSocket upgrade proxy (execWebSocketProxy.ts, registered from this
  //      plugin) looks up the session and proxies to the OpenRiti API using
  //      the stored token.
  //
  // podName/containerName are optional: present when launched from a specific
  // Pod node in the K8s resource tree, omitted for the component/environment
  // fallback where the control plane resolves the pod.
  router.post('/exec/init', requireAuth, async (req, res) => {
    const {
      namespaceName,
      projectName,
      componentName,
      environment,
      podName,
      containerName,
    } = req.body;

    if (!namespaceName || !projectName || !componentName || !environment) {
      throw new InputError(
        'namespaceName, projectName, componentName and environment are required in request body',
      );
    }

    const userToken = getUserTokenFromRequest(req);
    if (!userToken) {
      throw new InputError('User token is required for exec sessions');
    }

    // Enforce component:exec server-side. Skipped when auth is disabled
    // (guest/demo mode), matching the frontend which auto-allows in that mode.
    if (authEnabled) {
      const allowed = await authzService.evaluateComponentAction(
        {
          action: 'component:exec',
          namespaceName: namespaceName as string,
          projectName: projectName as string,
          componentName: componentName as string,
          environment: environment as string,
        },
        userToken,
      );
      if (!allowed) {
        throw new NotAllowedError(
          `You do not have permission to exec into ${componentName} in ${environment}`,
        );
      }
    }

    const sessionId = execSessionStore.create({
      token: userToken,
      namespaceName: namespaceName as string,
      projectName: projectName as string,
      componentName: componentName as string,
      environment: environment as string,
      podName: podName ? (podName as string) : undefined,
      containerName: containerName ? (containerName as string) : undefined,
      releaseLine: requestReleaseLine(req),
    });

    res.json({ sessionId, ttlSeconds: 30 });
  });

  // SSE proxy for Cilium Hubble wirelogs from openchoreo-api (PR #3571).
  // Frontend opens an EventSource against this route; we open the upstream
  // stream with the user's bearer token and pipe chunks straight through.
  router.get('/wirelogs/stream', requireAuth, async (req, res) => {
    const { namespaceName, environmentName, projectName, componentName } =
      req.query;

    if (!namespaceName || !environmentName || !projectName) {
      throw new InputError(
        'namespaceName, environmentName and projectName are required query parameters',
      );
    }

    const userToken = getUserTokenFromRequest(req);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    // A single AbortController ends the stream on either client disconnect or
    // the hard timeout; `timedOut` records which, so on a timeout we can send
    // the client an explicit `timeout` frame (the connection is still open),
    // whereas on a client disconnect there's nothing to write to. Listen on
    // `res` 'close' (not `req`) to avoid the race where the request stream
    // closes before the upstream fetch is even established.
    const abortController = new AbortController();
    let timedOut = false;
    const onClientClose = () => abortController.abort();
    res.on('close', onClientClose);
    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, wirelogsStreamTimeoutMs);

    // Announce the hard cap up front so the UI can warn the user before it
    // hits and label the eventual stop accurately.
    res.write(
      `event: meta\ndata: ${JSON.stringify({
        hardTimeoutMs: wirelogsStreamTimeoutMs,
      })}\n\n`,
    );

    let upstream: Response;
    try {
      upstream = await wirelogsInfoService.openStream(
        {
          namespaceName: namespaceName as string,
          environmentName: environmentName as string,
          projectName: projectName as string,
          componentName: componentName as string | undefined,
          releaseLine: requestReleaseLine(req),
          allReleaseLines: req.query.allReleaseLines === 'true',
        },
        userToken,
        abortController.signal,
      );
    } catch (err) {
      clearTimeout(timeoutHandle);
      res.off('close', onClientClose);
      // The abort fired before the upstream finished opening: either the hard
      // timeout (emit a timeout frame, matching the mid-stream path) or a
      // client disconnect (nothing to write to — just end quietly). Only a
      // genuine open failure falls through to the error frame.
      if (abortController.signal.aborted) {
        if (timedOut && !res.writableEnded && !res.destroyed) {
          try {
            res.write(
              `event: timeout\ndata: ${JSON.stringify({
                hardTimeoutMs: wirelogsStreamTimeoutMs,
                message: `Wirelogs stream stopped after ${Math.round(
                  wirelogsStreamTimeoutMs / 60000,
                )} minutes`,
              })}\n\n`,
            );
          } catch {
            // client vanished between the check and the write — nothing to do
          }
        }
        res.end();
        return;
      }
      logger.error(
        `Failed to open wirelogs upstream: ${(err as Error).message}`,
      );
      res.write(
        `event: error\ndata: ${JSON.stringify({
          message: 'Failed to open wirelogs stream',
        })}\n\n`,
      );
      res.end();
      return;
    }

    if (!upstream.ok || !upstream.body) {
      clearTimeout(timeoutHandle);
      res.off('close', onClientClose);
      const status = upstream.status;
      const errorText = await upstream.text().catch(() => '');
      logger.warn(
        `Wirelogs upstream returned ${status}: ${errorText.slice(0, 200)}`,
      );
      res.write(
        `event: error\ndata: ${JSON.stringify({
          status,
          message: errorText || `Upstream returned ${status}`,
        })}\n\n`,
      );
      res.end();
      return;
    }

    const reader = upstream.body.getReader();
    try {
      let streaming = true;
      while (streaming) {
        const { value, done } = await reader.read();
        if (done) {
          streaming = false;
          break;
        }
        if (!res.write(Buffer.from(value))) {
          await new Promise<void>(resolve => {
            const onSettled = () => {
              res.off('drain', onSettled);
              res.off('close', onSettled);
              abortController.signal.removeEventListener('abort', onSettled);
              resolve();
            };
            res.once('drain', onSettled);
            res.once('close', onSettled);
            // Unblock a stalled backpressure wait when the hard timeout fires.
            abortController.signal.addEventListener('abort', onSettled, {
              once: true,
            });
          });
          if (abortController.signal.aborted) {
            streaming = false;
            break;
          }
        }
      }
    } catch (err) {
      if (!abortController.signal.aborted) {
        logger.warn(`Wirelogs stream interrupted: ${(err as Error).message}`);
      }
    } finally {
      clearTimeout(timeoutHandle);
      res.off('close', onClientClose);
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      // Hard timeout (client still connected): tell the UI explicitly so it
      // can show a "stopped by server" message rather than a generic error.
      if (timedOut && !res.writableEnded) {
        logger.info(
          `Wirelogs stream hit hard timeout after ${wirelogsStreamTimeoutMs}ms ` +
            `(namespace=${namespaceName} environment=${environmentName})`,
        );
        try {
          res.write(
            `event: timeout\ndata: ${JSON.stringify({
              hardTimeoutMs: wirelogsStreamTimeoutMs,
              message: `Wirelogs stream stopped after ${Math.round(
                wirelogsStreamTimeoutMs / 60000,
              )} minutes`,
            })}\n\n`,
          );
        } catch {
          // client vanished between the check and the write — nothing to do
        }
      }
      res.end();
    }
  });

  return router;
}
