import {
  coreServices,
  createBackendPlugin,
} from '@backstage/backend-plugin-api';
import { createRouter } from './router';
import { registerExecWebSocketProxy } from './execWebSocketProxy';
import type { Server } from 'node:http';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { EnvironmentInfoService } from './services/EnvironmentService/EnvironmentInfoService';
import { CellDiagramInfoService } from './services/CellDiagramService/CellDiagramInfoService';
import { BuildInfoService } from './services/BuildService/BuildInfoService';
import { ComponentInfoService } from './services/ComponentService/ComponentInfoService';
import { ProjectInfoService } from './services/ProjectService/ProjectInfoService';
import { WorkloadInfoService } from './services/WorkloadService/WorkloadInfoService';
import { DashboardInfoService } from './services/DashboardService/DashboardInfoService';
import { TraitInfoService } from './services/TraitService/TraitInfoService';
import { ClusterTraitInfoService } from './services/ClusterTraitService/ClusterTraitInfoService';
import { ClusterComponentTypeInfoService } from './services/ClusterComponentTypeService/ClusterComponentTypeInfoService';
import { ResourceTypeInfoService } from './services/ResourceTypeService/ResourceTypeInfoService';
import { ClusterResourceTypeInfoService } from './services/ClusterResourceTypeService/ClusterResourceTypeInfoService';
import { ResourceReleaseInfoService } from './services/ResourceReleaseService/ResourceReleaseInfoService';
import { ComponentEndpointFollowService } from './services/EnvironmentService/ComponentEndpointFollowService';
import { EndpointInfoService } from './services/EndpointService/EndpointInfoService';
import { ProjectReleaseInfoService } from './services/ProjectReleaseService/ProjectReleaseInfoService';
import { ReleaseBindingRevisionService } from './services/ReleaseBindingRevisionService/ReleaseBindingRevisionService';
import { SecretReferencesService } from './services/SecretReferencesService/SecretReferencesService';
import { SecretsService } from './services/SecretsService/SecretsService';
import { AuthzService } from './services/AuthzService/AuthzService';
import { DataPlaneInfoService } from './services/DataPlaneService/DataPlaneInfoService';
import { ClusterDataPlaneInfoService } from './services/ClusterDataPlaneService/ClusterDataPlaneInfoService';
import { PlatformResourceService } from './services/PlatformResourceService/PlatformResourceService';
import { WirelogsInfoService } from './services/WirelogsService/WirelogsInfoService';
import { VersionService } from './services/VersionService/VersionService';
import { openChoreoTokenServiceRef } from '@openchoreo/openchoreo-auth';
import { openchoreoPermissions } from '@openchoreo/backstage-plugin-common';
import {
  matchesCapability,
  openchoreoNamespacedResourceRef,
} from '@openchoreo/backstage-plugin-permission-backend-module-openchoreo-policy';
import {
  annotationStoreRef,
  immediateCatalogServiceRef,
} from '@openchoreo/backstage-plugin-catalog-backend-module';

/**
 * choreoPlugin backend plugin
 *
 * @public
 */
export const choreoPlugin = createBackendPlugin({
  pluginId: 'openchoreo',
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
        auth: coreServices.auth,
        httpAuth: coreServices.httpAuth,
        httpRouter: coreServices.httpRouter,
        catalog: catalogServiceRef,
        permissions: coreServices.permissions,
        permissionsRegistry: coreServices.permissionsRegistry,
        discovery: coreServices.discovery,
        config: coreServices.rootConfig,
        tokenService: openChoreoTokenServiceRef,
        annotationStore: annotationStoreRef,
        immediateCatalog: immediateCatalogServiceRef,
      },
      async init({
        logger,
        config,
        httpRouter,
        tokenService,
        catalog,
        permissionsRegistry,
        auth,
        annotationStore,
        immediateCatalog,
      }) {
        const openchoreoConfig = config.getOptionalConfig('openriti');

        if (!openchoreoConfig) {
          logger.info('OpenChoreo plugin disabled - no configuration found');
          return;
        }

        const baseUrl = openchoreoConfig.getString('baseUrl');

        // Check if auth feature is enabled (defaults to true)
        // When auth is enabled, mutating operations require a valid user token
        const authEnabled =
          config.getOptionalBoolean('openriti.features.auth.enabled') ?? true;

        // Hard cap on a single wirelogs SSE stream. Wirelogs have no upstream
        // timeout (the openchoreo-api disables the write deadline for SSE), so
        // the backend proxy enforces one to stop runaway streams. Default 15m.
        // Guard against a non-positive value (would abort streams instantly)
        // and against overflowing setTimeout's max delay.
        const configuredWirelogsTimeoutSeconds =
          config.getOptionalNumber(
            'openriti.observability.wirelogs.streamTimeoutSeconds',
          ) ?? 900;
        const wirelogsStreamTimeoutMs =
          Number.isFinite(configuredWirelogsTimeoutSeconds) &&
          configuredWirelogsTimeoutSeconds > 0
            ? Math.min(configuredWirelogsTimeoutSeconds * 1000, 2_147_483_647)
            : 900_000;

        // All services use user tokens forwarded from the frontend
        // No default token - services require token parameter for each API call
        const environmentInfoService = new EnvironmentInfoService(
          logger,
          baseUrl,
        );

        const cellDiagramInfoService = new CellDiagramInfoService(
          logger,
          baseUrl,
          config,
        );

        const buildInfoService = new BuildInfoService(logger, baseUrl);

        const componentInfoService = new ComponentInfoService(logger, baseUrl);

        const projectInfoService = new ProjectInfoService(logger, baseUrl);

        const workloadInfoService = new WorkloadInfoService(logger, baseUrl);

        const dashboardInfoService = new DashboardInfoService(logger, baseUrl);

        const traitInfoService = new TraitInfoService(logger, baseUrl);

        const clusterTraitInfoService = new ClusterTraitInfoService(
          logger,
          baseUrl,
        );

        const clusterComponentTypeInfoService =
          new ClusterComponentTypeInfoService(logger, baseUrl);

        const resourceTypeInfoService = new ResourceTypeInfoService(
          logger,
          baseUrl,
        );

        const clusterResourceTypeInfoService =
          new ClusterResourceTypeInfoService(logger, baseUrl);

        const resourceReleaseInfoService = new ResourceReleaseInfoService(
          logger,
          baseUrl,
        );

        const endpointInfoService = new EndpointInfoService(logger, baseUrl);
        // Takes a component's Endpoints with it on deploy, promote, redeploy
        // and undeploy, writing their bindings through the environment service.
        const componentEndpointFollowService =
          new ComponentEndpointFollowService(
            logger,
            baseUrl,
            environmentInfoService,
          );

        const projectReleaseInfoService = new ProjectReleaseInfoService(
          logger,
          baseUrl,
        );

        const releaseBindingRevisionService = new ReleaseBindingRevisionService(
          logger,
          baseUrl,
        );

        const secretReferencesInfoService = new SecretReferencesService(
          logger,
          baseUrl,
        );

        const secretsService = new SecretsService(logger, baseUrl);

        const authzService = new AuthzService(logger, baseUrl);

        const dataPlaneInfoService = new DataPlaneInfoService(logger, baseUrl);

        const clusterDataPlaneInfoService = new ClusterDataPlaneInfoService(
          logger,
          baseUrl,
        );

        const platformResourceService = new PlatformResourceService(
          logger,
          baseUrl,
        );

        const wirelogsInfoService = new WirelogsInfoService(logger, baseUrl);

        const versionService = new VersionService(logger, baseUrl);

        // Register OpenRiti component permissions with the permissions registry
        // This enables CONDITIONAL permission checks against catalog entities
        const namespacedResourcePermissions = openchoreoPermissions.filter(
          p =>
            'resourceType' in p &&
            p.resourceType === openchoreoNamespacedResourceRef.resourceType,
        );

        permissionsRegistry.addResourceType({
          resourceRef: openchoreoNamespacedResourceRef,
          permissions: namespacedResourcePermissions,
          // v1.51 `PermissionsRegistryService.addResourceType` types `rules`
          // as `PermissionRule<TResource, TQuery, TResourceType>[]` (3
          // generics) while `createPermissionRule` returns the more specific
          // 4-generic `PermissionRule<..., TParams>`. Widening cast — the
          // runtime contract is identical.
          rules: [matchesCapability as any],
          getResources: async (resourceRefs: string[]) => {
            try {
              // Get service credentials for catalog access
              const credentials = await auth.getOwnServiceCredentials();
              // Fetch entities by refs for permission rule evaluation
              const response = await catalog.getEntitiesByRefs(
                { entityRefs: resourceRefs },
                { credentials } as Parameters<
                  typeof catalog.getEntitiesByRefs
                >[1],
              );
              return response.items;
            } catch (error) {
              logger.error(
                `Failed to fetch entities for permission check`,
                error as Error,
              );
              return resourceRefs.map(() => undefined);
            }
          },
        });

        // Arm the exec WebSocket upgrade handler from this plugin via
        // req.socket.server (signals-backend pattern), once per server.
        const execWsArmedServers = new WeakSet<Server>();
        httpRouter.use((req, _res, next) => {
          const server = (req.socket as unknown as { server?: Server }).server;
          if (server && !execWsArmedServers.has(server)) {
            execWsArmedServers.add(server);
            registerExecWebSocketProxy(server, config, logger);
          }
          next();
        });

        httpRouter.use(
          await createRouter({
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
            defaultOwner:
              config.getOptionalString('openriti.defaultOwner') || 'guests',
            catalogService: catalog,
            auth,
            tokenService,
            authEnabled,
            wirelogsStreamTimeoutMs,
            logger,
          }),
        );
      },
    });
  },
});
