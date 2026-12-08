import { rootHttpRouterServiceFactory } from '@backstage/backend-defaults/rootHttpRouter';
import { HostDiscovery } from '@backstage/backend-defaults/discovery';
import type { RootConfigService } from '@backstage/backend-plugin-api';
import { createIdpTokenHeaderMiddleware } from '@openchoreo/openchoreo-auth';
import { createThunderMcpBridge } from './thunderMcpBridge';

/**
 * The openchoreo-token provider config when the MCP bridge should run: the
 * block is set and openchoreo.features.auth.enabled is not false, the same
 * condition under which OpenChoreoTokenAuthModule registers the provider.
 */
export function mcpBridgeConfig(config: RootConfigService) {
  const authEnabled =
    config.getOptionalBoolean('openchoreo.features.auth.enabled') ?? true;
  return authEnabled
    ? config.getOptionalConfig('auth.providers.openchoreo-token')
    : undefined;
}

/**
 * Root HTTP router service factory pre-configured with the OpenChoreo IDP
 * token header middleware.
 *
 * The middleware reads the IDP token from the x-openchoreo-token header and
 * establishes the AsyncLocalStorage context so getUserTokenFromContext() works
 * in the permission policy and elsewhere. It must wrap ALL route handlers,
 * which is why it is registered on the root HTTP router before applyDefaults().
 *
 * Included in {@link portalBackendFeatures}; exported separately for hosts
 * that compose their own backend from `portalServiceFactories` and
 * `portalFeatureLoaders`.
 *
 * @public
 */
export const portalRootHttpRouterServiceFactory = rootHttpRouterServiceFactory({
  configure: ({ app, applyDefaults, config }) => {
    const bridge = mcpBridgeConfig(config);
    if (bridge) {
      app.use(
        createThunderMcpBridge({
          issuer: bridge.getString('issuer'),
          backendBaseUrl: config.getString('backend.baseUrl'),
          discovery: HostDiscovery.fromConfig(config),
          scopes: ['openid', 'profile', 'email'],
        }),
      );
    }
    // Registered before applyDefaults() so it wraps all route handlers.
    app.use(createIdpTokenHeaderMiddleware());

    // applyDefaults() applies the standard middleware stack ONCE:
    // helmet, cors, compression, logging, rateLimit, then routes + error
    // handling. Do NOT re-apply any of these manually here.
    applyDefaults();
  },
});
