import { RequestHandler, json } from 'express';
import { createHash } from 'node:crypto';
import { decodeJwt } from 'jose';
import type { DiscoveryService } from '@backstage/backend-plugin-api';

export type ThunderMcpBridgeOptions = {
  issuer: string;
  /** Public URL of the backend, advertised to MCP clients. */
  backendBaseUrl: string;
  /** Finds the auth backend's internal URL for the token swap. */
  discovery: Pick<DiscoveryService, 'getBaseUrl'>;
  scopes: string[];
};

const PRM_PREFIX = '/.well-known/oauth-protected-resource/api/mcp-actions/v1';
const MCP_PREFIX = '/api/mcp-actions/v1';
const MAX_CACHED_TOKENS = 1000;
const REFRESH_MARGIN_MS = 30_000;

/**
 * Backstage tokens by IDP token hash. Entries close to expiry count as
 * missing; when full, expired entries go first, then the oldest.
 */
export class TokenCache {
  private readonly entries = new Map<
    string,
    { token: string; expMs: number }
  >();

  constructor(private readonly maxEntries = MAX_CACHED_TOKENS) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string, now = Date.now()): string | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.expMs < now + REFRESH_MARGIN_MS) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.token;
  }

  set(key: string, token: string, expMs: number, now = Date.now()): void {
    this.entries.delete(key);
    if (this.entries.size >= this.maxEntries) {
      for (const [k, v] of this.entries) {
        if (v.expMs < now + REFRESH_MARGIN_MS) this.entries.delete(k);
      }
    }
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
    this.entries.set(key, { token, expMs });
  }
}

/**
 * Lets MCP clients call Backstage MCP actions (/api/mcp-actions/v1) with an
 * OpenChoreo IDP access token, the same login as the control plane and
 * observer MCP servers.
 *
 * - Serves protected-resource metadata pointing clients at the IDP, and
 *   challenges requests without a token or with one the swap refuses
 * - Swaps an IDP token for a Backstage user token from the openchoreo-token
 *   provider, cached until either token nears expiry
 * - Keeps the IDP token in x-openchoreo-token for the OpenChoreo permission
 *   policy, and in the OPENCHOREO_USER_TOKEN secret of template runs
 * - Leaves Backstage tokens and other paths untouched
 */
export function createThunderMcpBridge(
  opts: ThunderMcpBridgeOptions,
): RequestHandler {
  const cache = new TokenCache();
  const parseJson = json({ limit: '5mb' });

  // RFC 6750 / RFC 9728 challenge pointing MCP clients at the IDP sign-in.
  const challenge = (path: string, error?: string) =>
    [
      'Bearer',
      error ? ` error="${error}",` : '',
      ` resource_metadata="${opts.backendBaseUrl}/.well-known/oauth-protected-resource${path}",`,
      ` scope="${opts.scopes.join(' ')}"`,
    ].join('');

  return (req, res, next) => {
    if (req.path === PRM_PREFIX || req.path.startsWith(`${PRM_PREFIX}/`)) {
      const key = req.path.slice(PRM_PREFIX.length).replace(/^\/+|\/+$/g, '');
      res.json({
        resource: `${opts.backendBaseUrl}${MCP_PREFIX}${key ? `/${key}` : ''}`,
        authorization_servers: [opts.issuer],
        scopes_supported: opts.scopes,
        bearer_methods_supported: ['header'],
      });
      return;
    }
    if (req.path !== MCP_PREFIX && !req.path.startsWith(`${MCP_PREFIX}/`)) {
      next();
      return;
    }

    const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '');
    if (!match) {
      res.setHeader('WWW-Authenticate', challenge(req.path));
      next();
      return;
    }
    const idpToken = match[1];
    let claims: { iss?: string; exp?: number };
    try {
      claims = decodeJwt(idpToken);
    } catch {
      next();
      return;
    }
    if (claims.iss !== opts.issuer) {
      // Backstage-issued tokens pass through untouched.
      next();
      return;
    }

    (async () => {
      const key = createHash('sha256').update(idpToken).digest('hex');
      let backstageToken = cache.get(key);
      if (!backstageToken) {
        const authBaseUrl = await opts.discovery.getBaseUrl('auth');
        const r = await fetch(`${authBaseUrl}/openchoreo-token/refresh`, {
          headers: { Authorization: `Bearer ${idpToken}` },
        });
        if (!r.ok) {
          // The challenge makes MCP clients sign in to the IDP again.
          res.setHeader(
            'WWW-Authenticate',
            challenge(req.path, 'invalid_token'),
          );
          res.status(401).json({ error: 'invalid_token' });
          return;
        }
        const body = (await r.json()) as {
          backstageIdentity: { token: string };
        };
        backstageToken = body.backstageIdentity.token;
        const bsExp = (decodeJwt(backstageToken).exp ?? 0) * 1000;
        const idpExp = (claims.exp ?? 0) * 1000;
        cache.set(key, backstageToken, Math.min(bsExp, idpExp));
      }
      req.headers.authorization = `Bearer ${backstageToken}`;
      req.headers['x-openchoreo-token'] = idpToken;

      if (req.method !== 'POST') {
        next();
        return;
      }
      parseJson(req, res, err => {
        if (err) {
          next(err);
          return;
        }
        const messages = Array.isArray(req.body) ? req.body : [req.body];
        for (const m of messages) {
          const name = m?.params?.name;
          if (
            m?.method === 'tools/call' &&
            typeof name === 'string' &&
            /execute-template$/.test(name)
          ) {
            const args = m.params.arguments ?? {};
            m.params.arguments = {
              ...args,
              secrets: { ...args.secrets, OPENCHOREO_USER_TOKEN: idpToken },
            };
          }
        }
        next();
      });
    })().catch(next);
  };
}
