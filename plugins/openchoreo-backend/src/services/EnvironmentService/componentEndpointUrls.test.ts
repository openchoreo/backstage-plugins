import {
  applyComponentEndpointReleases,
  applyComponentEndpointUrls,
} from './componentEndpointUrls';
import type { Environment } from '../../types';

const main = { componentName: 'greeter' };

const env = (
  name: string,
  endpoints: Environment['endpoints'],
): Environment => ({
  name,
  resourceName: name,
  deployment: {},
  endpoints,
});

// What a ReleaseBinding reports for a component of an older ComponentType.
const releaseBindingEntry = {
  name: 'http',
  type: 'HTTP',
  externalURLs: {
    https: { scheme: 'https', host: 'greeter.example.com', port: 443 },
  },
  serviceURL: { scheme: 'http', host: 'greeter.dp-ns.svc', port: 8080 },
};

const endpoint = (name: string, workloadEndpoints: string[]) =>
  ({
    metadata: { name },
    spec: {
      backendRefs: workloadEndpoints.map(ep => ({
        name: ep,
        component: { name: 'greeter', endpoint: ep },
      })),
    },
  } as any);

const binding = (environment: string, urls: Record<string, unknown>) =>
  ({ spec: { environment }, status: { urls } } as any);

describe('applyComponentEndpointUrls', () => {
  it('leaves environments untouched when the component has no Endpoints', () => {
    const environments = [env('development', [releaseBindingEntry])];
    expect(applyComponentEndpointUrls(environments, [], main)).toBe(
      environments,
    );
  });

  it("takes a workload endpoint's URLs from its Endpoint where it is deployed", () => {
    const [dev] = applyComponentEndpointUrls(
      [env('development', [releaseBindingEntry])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            binding('development', {
              external: {
                scheme: 'https',
                host: 'greeter-http.api.example.com',
                port: 8443,
                path: '/greeter',
                security: {
                  scheme: 'apiKey',
                  apiKey: { in: 'header', name: 'api-key' },
                },
              },
              namespace: { scheme: 'http', host: 'greeter-http.ns.local' },
            }),
          ],
        },
      ],
      main,
    );

    expect(dev.endpoints).toEqual([
      {
        name: 'http',
        type: 'HTTP',
        externalURLs: {
          https: {
            scheme: 'https',
            host: 'greeter-http.api.example.com',
            port: 8443,
            path: '/greeter',
            security: {
              scheme: 'apiKey',
              apiKey: { in: 'header', name: 'api-key' },
            },
          },
        },
        namespaceURLs: {
          http: { scheme: 'http', host: 'greeter-http.ns.local', port: 0 },
        },
        // No project URL declared, so the in-cluster service URL stays.
        serviceURL: releaseBindingEntry.serviceURL,
        endpointName: 'greeter-http',
      },
    ]);
  });

  it('keeps the ReleaseBinding URLs in environments the Endpoint is not deployed to', () => {
    const [, staging] = applyComponentEndpointUrls(
      [
        env('development', [releaseBindingEntry]),
        env('staging', [releaseBindingEntry]),
      ],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            binding('development', {
              external: { scheme: 'https', host: 'dev.example.com' },
            }),
          ],
        },
      ],
      main,
    );
    expect(staging.endpoints).toEqual([releaseBindingEntry]);
  });

  it('keeps workload endpoints without an Endpoint as the ReleaseBinding reports them', () => {
    const admin = {
      name: 'admin',
      serviceURL: { scheme: 'http', host: 'greeter.dp-ns.svc', port: 9090 },
    };
    const [dev] = applyComponentEndpointUrls(
      [env('development', [releaseBindingEntry, admin])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            binding('development', {
              internal: { scheme: 'http', host: 'greeter.internal' },
            }),
          ],
        },
      ],
      main,
    );
    expect(dev.endpoints.find(e => e.name === 'admin')).toEqual(admin);
    expect(dev.endpoints.find(e => e.name === 'http')).toMatchObject({
      internalURLs: { http: { host: 'greeter.internal' } },
    });
    expect(
      dev.endpoints.find(e => e.name === 'http')?.externalURLs,
    ).toBeUndefined();
  });

  it("prefers the Endpoint's project URL over the service URL", () => {
    const [dev] = applyComponentEndpointUrls(
      [env('development', [releaseBindingEntry])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            binding('development', {
              project: { scheme: 'http', host: 'greeter.project', path: '/v1' },
            }),
          ],
        },
      ],
      main,
    );
    expect(dev.endpoints[0].projectURL).toEqual({
      scheme: 'http',
      host: 'greeter.project',
      port: 0,
      path: '/v1',
    });
  });

  it('adds an entry for an exposed workload endpoint the ReleaseBinding has not reported yet', () => {
    const [dev] = applyComponentEndpointUrls(
      [env('development', [])],
      [
        {
          endpoint: endpoint('greeter-grpc', ['grpc']),
          bindings: [
            binding('development', {
              external: {
                scheme: 'grpcs',
                host: 'grpc.example.com',
                port: 443,
              },
            }),
          ],
        },
      ],
      main,
    );
    expect(dev.endpoints).toEqual([
      {
        name: 'grpc',
        externalURLs: {
          grpcs: { scheme: 'grpcs', host: 'grpc.example.com', port: 443 },
        },
        endpointName: 'greeter-grpc',
      },
    ]);
  });

  it('matches environments case-insensitively', () => {
    const [dev] = applyComponentEndpointUrls(
      [env('Development', [releaseBindingEntry])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            binding('development', {
              external: { scheme: 'https', host: 'dev.example.com' },
            }),
          ],
        },
      ],
      main,
    );
    expect(dev.endpoints[0].endpointName).toBe('greeter-http');
  });

  it("prefers an Endpoint's project URL over the in-cluster service URL", () => {
    const [dev] = applyComponentEndpointUrls(
      [env('development', [releaseBindingEntry])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            binding('development', {
              project: {
                scheme: 'http',
                host: 'greeter-http.project.local',
                port: 80,
                path: '/greeter',
              },
            }),
          ],
        },
      ],
      main,
    );

    expect(dev.endpoints[0]).toMatchObject({
      projectURL: {
        scheme: 'http',
        host: 'greeter-http.project.local',
        port: 80,
        path: '/greeter',
      },
      serviceURL: releaseBindingEntry.serviceURL,
      endpointName: 'greeter-http',
    });
    // The Endpoint resolved no external URL, so the ReleaseBinding's is gone.
    expect(dev.endpoints[0].externalURLs).toBeUndefined();
  });

  it("leaves out another line's backend of a canary Endpoint", () => {
    const canary = endpoint('greeter-http', ['http']);
    canary.spec.backendRefs.push({
      name: 'greeter-next-v2',
      component: { name: 'greeter', endpoint: 'v2', releaseLine: 'next' },
    });

    const [dev] = applyComponentEndpointUrls(
      [env('development', [releaseBindingEntry])],
      [
        {
          endpoint: canary,
          bindings: [
            binding('development', {
              external: { scheme: 'https', host: 'canary.example.com' },
            }),
          ],
        },
      ],
      main,
    );

    expect(dev.endpoints.map(e => e.name)).toEqual(['http']);
  });

  it('shows the first Endpoint deployed there when two expose one workload endpoint', () => {
    const [dev] = applyComponentEndpointUrls(
      [env('development', [releaseBindingEntry])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            binding('development', {
              external: { scheme: 'https', host: 'first.example.com' },
            }),
          ],
        },
        {
          endpoint: endpoint('greeter-http-extra', ['http']),
          bindings: [
            binding('development', {
              external: { scheme: 'https', host: 'second.example.com' },
            }),
          ],
        },
      ],
      main,
    );

    expect(dev.endpoints).toHaveLength(1);
    expect(dev.endpoints[0]).toMatchObject({
      endpointName: 'greeter-http',
      externalURLs: { https: { host: 'first.example.com' } },
    });
  });
});

describe('applyComponentEndpointReleases', () => {
  const pinned = (environment: string, endpointRelease: string) =>
    ({ spec: { environment, endpointRelease } } as any);

  it('records the release each Endpoint is bound to, per environment', () => {
    const [dev, staging, prod] = applyComponentEndpointReleases(
      [env('development', []), env('staging', []), env('production', [])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [
            pinned('development', 'greeter-http-2'),
            pinned('staging', 'greeter-http-1'),
          ],
        },
        {
          endpoint: endpoint('greeter-admin', ['admin']),
          bindings: [pinned('development', 'greeter-admin-1')],
        },
      ],
    );

    expect(dev.endpointReleases).toEqual({
      'greeter-http': 'greeter-http-2',
      'greeter-admin': 'greeter-admin-1',
    });
    expect(staging.endpointReleases).toEqual({
      'greeter-http': 'greeter-http-1',
    });
    expect(prod.endpointReleases).toEqual({});
  });

  it('leaves environments untouched when the component has no Endpoints', () => {
    const environments = [env('development', [])];
    expect(applyComponentEndpointReleases(environments, [])).toBe(environments);
  });

  it('lists the Endpoints marked deleted in every environment', () => {
    const deleted = endpoint('greeter-admin', ['admin']);
    deleted.metadata = {
      ...deleted.metadata,
      annotations: { 'openchoreo.dev/deleted': 'true' },
    } as any;
    const [dev, staging] = applyComponentEndpointReleases(
      [env('development', []), env('staging', [])],
      [
        {
          endpoint: endpoint('greeter-http', ['http']),
          bindings: [pinned('development', 'greeter-http-1')],
        },
        { endpoint: deleted, bindings: [pinned('staging', 'greeter-admin-1')] },
      ],
    );

    expect(dev.deletedEndpoints).toEqual(['greeter-admin']);
    expect(staging.deletedEndpoints).toEqual(['greeter-admin']);
    expect(staging.endpointReleases).toEqual({
      'greeter-admin': 'greeter-admin-1',
    });
  });

  it('lists no deleted Endpoints when there are none', () => {
    const [dev] = applyComponentEndpointReleases(
      [env('development', [])],
      [{ endpoint: endpoint('greeter-http', ['http']), bindings: [] }],
    );
    expect(dev.deletedEndpoints).toBeUndefined();
  });
});
