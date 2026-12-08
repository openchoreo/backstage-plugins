import {
  createBackendModule,
  coreServices,
} from '@backstage/backend-plugin-api';
import {
  authProvidersExtensionPoint,
  createOAuthProviderFactory,
} from '@backstage/plugin-auth-node';
import { openChoreoAuthenticator } from './oidcAuthenticator';
import { resolveOpenChoreoSignIn } from './signIn';

/**
 * OpenChoreo authentication backend module for Backstage.
 *
 * This module provides OAuth authentication for OpenChoreo.
 * It works with any OAuth2/OIDC-compliant identity provider configured in OpenChoreo.
 *
 * Features:
 * - Uses OAuth2 with explicit authorizationUrl and tokenUrl
 * - Includes pseudo-refresh token workaround for IDPs without refresh tokens
 * - Extracts user profile from JWT tokens
 * - Pre-caches user capabilities at sign-in for permission checks
 *
 * Configuration (user sign-in client — separate from the service client used by background tasks):
 * ```yaml
 * auth:
 *   providers:
 *     openchoreo-auth:
 *       development:
 *         clientId: ${OPENCHOREO_AUTH_CLIENT_ID}
 *         clientSecret: ${OPENCHOREO_AUTH_CLIENT_SECRET}
 *         authorizationUrl: ${OPENCHOREO_AUTH_AUTHORIZATION_URL}
 *         tokenUrl: ${OPENCHOREO_AUTH_TOKEN_URL}
 *         scope: 'openid profile email'
 * ```
 *
 * Background tasks (Catalog Provider) use a separate service client configured under
 * `openchoreo.auth` with `OPENCHOREO_SERVICE_CLIENT_ID` / `OPENCHOREO_SERVICE_CLIENT_SECRET`.
 *
 * This provider checks the openchoreo.features.auth.enabled config flag.
 * When disabled (false), this provider skips registration to allow guest mode.
 */
export const OpenChoreoAuthModule = createBackendModule({
  pluginId: 'auth',
  moduleId: 'openchoreo-auth',
  register(reg) {
    reg.registerInit({
      deps: {
        providers: authProvidersExtensionPoint,
        logger: coreServices.logger,
        config: coreServices.rootConfig,
        discovery: coreServices.discovery,
        auth: coreServices.auth,
      },
      async init({ providers, logger, config, discovery, auth }) {
        // Check if auth feature is enabled (defaults to true)
        const authEnabled =
          config.getOptionalBoolean('openchoreo.features.auth.enabled') ?? true;

        if (!authEnabled) {
          logger.info(
            'OpenChoreo auth provider disabled via openchoreo.features.auth.enabled=false',
          );
          return;
        }

        providers.registerProvider({
          providerId: 'openchoreo-auth',
          factory: createOAuthProviderFactory({
            authenticator: openChoreoAuthenticator,
            signInResolver: async (info, ctx) => {
              const claims = await resolveOpenChoreoSignIn(
                {
                  email: info.profile?.email,
                  accessToken: (info.result as any).session?.accessToken,
                  userinfo: (info.result as any).fullProfile?.userinfo,
                },
                { logger, discovery, auth },
              );
              return ctx.issueToken({ claims });
            },
          }),
        });

        logger.info('OpenChoreo auth provider registered');
      },
    });
  },
});
