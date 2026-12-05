import {
  coreServices,
  createBackendModule,
} from '@backstage/backend-plugin-api';
import {
  authProvidersExtensionPoint,
  createProxyAuthProviderFactory,
  createProxyAuthenticator,
  getBearerTokenFromAuthorizationHeader,
} from '@backstage/plugin-auth-node';
import { AuthenticationError } from '@backstage/errors';
import {
  DEFAULT_NAMESPACE,
  stringifyEntityRef,
} from '@backstage/catalog-model';
import { createRemoteJWKSet, jwtVerify } from 'jose';

type ThunderResult = {
  token: string;
  claims: Record<string, unknown>;
  email: string;
};

type ThunderContext = {
  issuer: string;
  audiences?: string[];
  jwks: ReturnType<typeof createRemoteJWKSet>;
  userinfoUrl: string;
};

/**
 * Backstage auth provider `openchoreo-token`: turns a verified OpenChoreo IDP
 * access token into a Backstage user token, so MCP clients that sign in with
 * the IDP can call Backstage MCP actions as that user.
 *
 * Active only when `auth.providers.openchoreo-token` is configured and
 * `openchoreo.features.auth.enabled` is not false.
 */
export const OpenChoreoTokenAuthModule = createBackendModule({
  pluginId: 'auth',
  moduleId: 'openchoreo-token-provider',
  register(reg) {
    reg.registerInit({
      deps: {
        providers: authProvidersExtensionPoint,
        logger: coreServices.logger,
        rootConfig: coreServices.rootConfig,
        discovery: coreServices.discovery,
        auth: coreServices.auth,
      },
      async init({ providers, logger, rootConfig, discovery, auth }) {
        const authEnabled =
          rootConfig.getOptionalBoolean('openchoreo.features.auth.enabled') ??
          true;
        if (!authEnabled) {
          return;
        }

        providers.registerProvider({
          providerId: 'openchoreo-token',
          factory: createProxyAuthProviderFactory({
            authenticator: createProxyAuthenticator<
              ThunderContext,
              ThunderResult,
              undefined
            >({
              defaultProfileTransform: async result => ({
                profile: { email: result.email },
              }),
              initialize({ config }) {
                return {
                  issuer: config.getString('issuer'),
                  audiences: config.getOptionalStringArray('audiences'),
                  jwks: createRemoteJWKSet(
                    new URL(config.getString('jwksUrl')),
                  ),
                  userinfoUrl: config.getString('userinfoUrl'),
                };
              },
              async authenticate({ req }, ctx) {
                const token = getBearerTokenFromAuthorizationHeader(
                  req.header('authorization'),
                );
                if (!token) {
                  throw new AuthenticationError('Missing bearer token');
                }
                const { payload } = await jwtVerify(token, ctx.jwks, {
                  issuer: ctx.issuer,
                  audience: ctx.audiences?.length ? ctx.audiences : undefined,
                });
                let email =
                  typeof payload.email === 'string' ? payload.email : undefined;
                if (!email) {
                  const res = await fetch(ctx.userinfoUrl, {
                    headers: { Authorization: `Bearer ${token}` },
                  });
                  if (res.ok) {
                    const info = (await res.json()) as { email?: string };
                    email = info.email;
                  }
                }
                if (!email && typeof payload.username === 'string') {
                  // user_mcp_client tokens carry username, not email.
                  email = payload.username;
                }
                if (!email) {
                  throw new AuthenticationError('Token carries no email');
                }
                return {
                  result: {
                    token,
                    claims: payload as Record<string, unknown>,
                    email,
                  },
                };
              },
            }),
            async signInResolver({ result }, ctx) {
              const groups = Array.isArray(result.claims.groups)
                ? (result.claims.groups as string[])
                : [];
              const userEntityRef = stringifyEntityRef({
                kind: 'User',
                namespace: DEFAULT_NAMESPACE,
                name: result.email,
              });
              const ent = [
                userEntityRef,
                ...groups.map(g =>
                  stringifyEntityRef({
                    kind: 'Group',
                    namespace: DEFAULT_NAMESPACE,
                    name: g.toLowerCase(),
                  }),
                ),
              ];
              // Same pre-cache as the browser sign-in, so permission checks
              // made without the IDP token header resolve this user.
              try {
                const base = await discovery.getBaseUrl('permission');
                const { token: serviceToken } =
                  await auth.getPluginRequestToken({
                    onBehalfOf: await auth.getOwnServiceCredentials(),
                    targetPluginId: 'permission',
                  });
                await fetch(`${base}/cache-capabilities`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${serviceToken}`,
                  },
                  body: JSON.stringify({
                    userEntityRef,
                    accessToken: result.token,
                  }),
                });
              } catch (e) {
                logger.warn(`Failed to pre-cache capabilities: ${e}`);
              }
              return ctx.issueToken({ claims: { sub: userEntityRef, ent } });
            },
          }),
        });
      },
    });
  },
});
