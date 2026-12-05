import { RequestHandler, json } from 'express';
import { createHash } from 'node:crypto';
import { decodeJwt } from 'jose';

// Prototype: lets MCP clients call mcp-actions with a Thunder token.
// The token is swapped for a Backstage user token (openchoreo-token provider)
// and kept as the IDP token header for the OpenChoreo permission policy.
export type ThunderMcpBridgeOptions = {
  issuer: string;
  /** Public URL of the backend, advertised to MCP clients. */
  backendBaseUrl: string;
  /** URL this backend answers on from inside its own process, for the token swap. */
  internalBaseUrl: string;
  scopes: string[];
};

const PRM_PREFIX = '/.well-known/oauth-protected-resource/api/mcp-actions/v1';
const MCP_PREFIX = '/api/mcp-actions/v1';

export function createThunderMcpBridge(
  opts: ThunderMcpBridgeOptions,
): RequestHandler {
  const cache = new Map<string, { token: string; expMs: number }>();
  const parseJson = json({ limit: '5mb' });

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
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${
          opts.backendBaseUrl
        }/.well-known/oauth-protected-resource${
          req.path
        }", scope="${opts.scopes.join(' ')}"`,
      );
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
      let hit = cache.get(key);
      if (!hit || hit.expMs < Date.now() + 30_000) {
        const r = await fetch(
          `${opts.internalBaseUrl}/api/auth/openchoreo-token/refresh`,
          { headers: { Authorization: `Bearer ${idpToken}` } },
        );
        if (!r.ok) {
          res.status(401).json({ error: 'invalid_token' });
          return;
        }
        const body = (await r.json()) as {
          backstageIdentity: { token: string };
        };
        const token = body.backstageIdentity.token;
        const bsExp = (decodeJwt(token).exp ?? 0) * 1000;
        const idpExp = (claims.exp ?? 0) * 1000;
        hit = { token, expMs: Math.min(bsExp, idpExp) };
        cache.set(key, hit);
      }
      req.headers.authorization = `Bearer ${hit.token}`;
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
          const name: string = m?.params?.name ?? '';
          if (m?.method === 'tools/call' && /execute-template$/.test(name)) {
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
