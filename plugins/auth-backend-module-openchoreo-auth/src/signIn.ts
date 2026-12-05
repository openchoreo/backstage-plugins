import {
  AuthService,
  DiscoveryService,
  LoggerService,
} from '@backstage/backend-plugin-api';
import {
  stringifyEntityRef,
  DEFAULT_NAMESPACE,
} from '@backstage/catalog-model';
import { decodeJwtUnsafe } from './jwtUtils';

/** Identity read from an OpenChoreo IDP sign-in. */
export type OpenChoreoSignInInput = {
  email?: string;
  /** The user's IDP access token. */
  accessToken?: string;
  /** The IDP's userinfo response, when there is one. */
  userinfo?: { groups?: unknown; group?: unknown };
};

export type OpenChoreoSignInDeps = {
  logger: LoggerService;
  discovery: DiscoveryService;
  auth: AuthService;
};

/** Groups from the access token's `groups` claim and from userinfo. */
export function openChoreoGroups(
  input: OpenChoreoSignInInput,
  logger: LoggerService,
): string[] {
  let groups: string[] = [];
  if (input.accessToken) {
    const payload = decodeJwtUnsafe(input.accessToken);
    if (payload?.groups && Array.isArray(payload.groups)) {
      groups = payload.groups;
    } else if (!payload) {
      logger.warn('Failed to decode access token for group extraction');
    }
  }

  const userinfo = input.userinfo;
  if (userinfo?.groups && Array.isArray(userinfo.groups)) {
    groups = [...new Set([...groups, ...(userinfo.groups as string[])])];
  } else if (userinfo?.group && typeof userinfo.group === 'string') {
    groups = [...new Set([...groups, userinfo.group])];
  }
  return groups;
}

/**
 * Maps an OpenChoreo IDP sign-in to Backstage claims, and pre-caches the
 * user's capabilities for permission checks. Shared by the browser sign-in
 * (openchoreo-auth) and the token provider (openchoreo-token), so both give
 * the same user, groups and permissions.
 */
export async function resolveOpenChoreoSignIn(
  input: OpenChoreoSignInInput,
  { logger, discovery, auth }: OpenChoreoSignInDeps,
): Promise<{ sub: string; ent: string[] }> {
  if (!input.email) {
    throw new Error(
      'User profile/email is undefined. Check if the identity provider is returning user info correctly.',
    );
  }

  const userEntityRef = stringifyEntityRef({
    kind: 'User',
    namespace: DEFAULT_NAMESPACE,
    name: input.email,
  });

  const ownershipEntityRefs = [
    userEntityRef,
    ...openChoreoGroups(input, logger).map(group =>
      stringifyEntityRef({
        kind: 'Group',
        namespace: DEFAULT_NAMESPACE,
        name: group.toLowerCase(),
      }),
    ),
  ];

  // Pre-cache capabilities so permission checks made without the IDP token
  // header, such as internal service calls, still resolve this user.
  if (input.accessToken) {
    try {
      const permissionBaseUrl = await discovery.getBaseUrl('permission');
      // A service token: with the default auth policy enforced, an
      // unauthenticated POST is rejected with 401.
      const { token: serviceToken } = await auth.getPluginRequestToken({
        onBehalfOf: await auth.getOwnServiceCredentials(),
        targetPluginId: 'permission',
      });
      const response = await fetch(`${permissionBaseUrl}/cache-capabilities`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serviceToken}`,
        },
        body: JSON.stringify({
          userEntityRef,
          accessToken: input.accessToken,
        }),
      });
      if (response.ok) {
        logger.info(`Pre-cached capabilities for ${userEntityRef}`);
      } else {
        logger.warn(
          `Failed to pre-cache capabilities: ${response.status} ${response.statusText}`,
        );
      }
    } catch (error) {
      // Log but don't fail sign-in if caching fails
      logger.warn(
        `Failed to pre-cache capabilities for ${userEntityRef}: ${error}`,
      );
    }
  }

  return { sub: userEntityRef, ent: ownershipEntityRefs };
}
