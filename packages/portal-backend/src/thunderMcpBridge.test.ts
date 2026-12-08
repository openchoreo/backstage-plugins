import express from 'express';
import request from 'supertest';
import { TokenCache, createThunderMcpBridge } from './thunderMcpBridge';

const ISSUER = 'http://thunder.test';
const BASE = 'http://portal.test';
const AUTH = 'http://localhost:7007/api/auth';
const MCP_PATH = '/api/mcp-actions/v1/check-authoring';

function jwt(payload: Record<string, unknown>): string {
  const enc = (o: object) =>
    Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'none' })}.${enc(payload)}.sig`;
}

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;

function makeApp() {
  const app = express();
  app.use(
    createThunderMcpBridge({
      issuer: ISSUER,
      backendBaseUrl: BASE,
      discovery: { getBaseUrl: async () => AUTH },
      scopes: ['openid', 'profile', 'email'],
    }),
  );
  // Stands in for mcp-actions: echoes what reached it.
  app.all('*', (req, res) => {
    if (!req.headers.authorization) {
      res.status(401).end();
      return;
    }
    res.json({
      authorization: req.headers.authorization,
      idpToken: req.headers['x-openchoreo-token'] ?? null,
      body: req.body ?? null,
    });
  });
  return app;
}

function mockSwap(backstageToken: string, status = 200) {
  return jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(
      new Response(
        JSON.stringify({ backstageIdentity: { token: backstageToken } }),
        { status },
      ),
    );
}

describe('createThunderMcpBridge', () => {
  afterEach(() => jest.restoreAllMocks());

  it('serves protected-resource metadata for an MCP server', async () => {
    const res = await request(makeApp()).get(
      `/.well-known/oauth-protected-resource${MCP_PATH}`,
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      resource: `${BASE}${MCP_PATH}`,
      authorization_servers: [ISSUER],
      scopes_supported: ['openid', 'profile', 'email'],
      bearer_methods_supported: ['header'],
    });
  });

  it('challenges a request without a token', async () => {
    const res = await request(makeApp()).post(MCP_PATH).send({});
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe(
      `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource${MCP_PATH}", scope="openid profile email"`,
    );
  });

  it('passes a token from another issuer through untouched', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const backstageToken = jwt({ iss: 'backstage', exp: inAnHour() });
    const res = await request(makeApp())
      .post(MCP_PATH)
      .set('Authorization', `Bearer ${backstageToken}`)
      .send({});
    expect(res.body.authorization).toBe(`Bearer ${backstageToken}`);
    expect(res.body.idpToken).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('leaves other paths alone', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const idpToken = jwt({ iss: ISSUER, exp: inAnHour() });
    const res = await request(makeApp())
      .get('/api/catalog/entities')
      .set('Authorization', `Bearer ${idpToken}`);
    expect(res.body.authorization).toBe(`Bearer ${idpToken}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('swaps an IDP token at the internal auth URL and keeps it for OpenChoreo', async () => {
    const backstageToken = jwt({ sub: 'user:default/a@b.c', exp: inAnHour() });
    const fetchSpy = mockSwap(backstageToken);
    const idpToken = jwt({ iss: ISSUER, exp: inAnHour() });

    const res = await request(makeApp())
      .post(MCP_PATH)
      .set('Authorization', `Bearer ${idpToken}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    expect(fetchSpy).toHaveBeenCalledWith(`${AUTH}/openchoreo-token/refresh`, {
      headers: { Authorization: `Bearer ${idpToken}` },
    });
    expect(res.body.authorization).toBe(`Bearer ${backstageToken}`);
    expect(res.body.idpToken).toBe(idpToken);
  });

  it('reuses a swapped token until it nears expiry', async () => {
    const fetchSpy = mockSwap(jwt({ exp: inAnHour() }));
    const idpToken = jwt({ iss: ISSUER, exp: inAnHour() });
    const app = makeApp();
    for (let i = 0; i < 2; i++) {
      await request(app)
        .post(MCP_PATH)
        .set('Authorization', `Bearer ${idpToken}`)
        .send({});
    }
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('adds the IDP token to the secrets of a template run', async () => {
    mockSwap(jwt({ exp: inAnHour() }));
    const idpToken = jwt({ iss: ISSUER, exp: inAnHour() });
    const res = await request(makeApp())
      .post(MCP_PATH)
      .set('Authorization', `Bearer ${idpToken}`)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'scaffolder.execute-template',
          arguments: { templateRef: 't', secrets: { OTHER: 'x' } },
        },
      });
    expect(res.body.body.params.arguments).toEqual({
      templateRef: 't',
      secrets: { OTHER: 'x', OPENCHOREO_USER_TOKEN: idpToken },
    });
  });

  it('challenges with invalid_token when the swap is refused', async () => {
    mockSwap('', 401);
    const idpToken = jwt({ iss: ISSUER, exp: inAnHour() });
    const res = await request(makeApp())
      .post(MCP_PATH)
      .set('Authorization', `Bearer ${idpToken}`)
      .send({});
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe(
      `Bearer error="invalid_token", resource_metadata="${BASE}/.well-known/oauth-protected-resource${MCP_PATH}", scope="openid profile email"`,
    );
  });
});

describe('TokenCache', () => {
  const now = 1_000_000;
  const later = now + 3_600_000;

  it('treats an entry close to expiry as missing and drops it', () => {
    const cache = new TokenCache();
    cache.set('a', 'token-a', now + 10_000, now);
    expect(cache.get('a', now)).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('returns a live entry', () => {
    const cache = new TokenCache();
    cache.set('a', 'token-a', later, now);
    expect(cache.get('a', now)).toBe('token-a');
  });

  it('drops expired entries first when full', () => {
    const cache = new TokenCache(2);
    cache.set('live', 'l', later, now);
    cache.set('expired', 'e', now + 1_000, now);
    cache.set('new', 'n', later, now);
    expect(cache.get('live', now)).toBe('l');
    expect(cache.get('new', now)).toBe('n');
    expect(cache.size).toBe(2);
  });

  it('drops the oldest entry when full of live entries', () => {
    const cache = new TokenCache(2);
    cache.set('first', '1', later, now);
    cache.set('second', '2', later, now);
    cache.set('third', '3', later, now);
    expect(cache.get('first', now)).toBeUndefined();
    expect(cache.get('second', now)).toBe('2');
    expect(cache.get('third', now)).toBe('3');
  });
});
