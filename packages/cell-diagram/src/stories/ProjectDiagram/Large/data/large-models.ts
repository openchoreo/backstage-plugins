import {
  ComponentType,
  ConnectionType,
  Observations,
  Project,
} from '../../../../types';

// Made-up projects with 12, 16 and 20 components, shaped like OpenChoreo
// projects: HTTP calls between components, datastores (resources), calls to
// other projects and internet / intranet exposure.

interface ComponentSpec {
  id: string;
  type?: string;
  /** exposed to the internet (north gateway) */
  ext?: boolean;
  /** exposed to the intranet (west gateway) */
  int?: boolean;
  /** components in the same project it calls */
  deps?: string[];
  /** datastores it uses */
  ds?: string[];
  /** `project:component` it calls in other projects */
  xproj?: string[];
}

const ORG = 'acme';

function mk(name: string, specs: ComponentSpec[]): Project {
  return {
    id: name,
    name,
    modelVersion: 'v1',
    components: specs.map(s => ({
      id: s.id,
      label: s.id,
      version: 'v1',
      type: (s.type ?? ComponentType.SERVICE) as ComponentType,
      services: {
        [`${ORG}:${name}:${s.id}:api`]: {
          id: `${ORG}:${name}:${s.id}:api`,
          label: 'api',
          type: 'http',
          dependencyIds: [],
          deploymentMetadata: {
            gateways: {
              internet: { isExposed: !!s.ext },
              intranet: { isExposed: !!s.int },
            },
          },
        },
      },
      connections: [
        ...(s.deps ?? []).map(d => ({
          id: `${ORG}:${name}:${d}:api`,
          type: ConnectionType.HTTP,
          onPlatform: true,
        })),
        ...(s.ds ?? []).map(d => ({
          id: `${ORG}:${d}`,
          label: d,
          type: ConnectionType.Datastore,
          onPlatform: true,
        })),
        ...(s.xproj ?? []).map(d => ({
          id: `${ORG}:${d}:api`,
          type: ConnectionType.HTTP,
          onPlatform: false,
        })),
      ],
    })),
  };
}

export const shop12 = mk('shop', [
  { id: 'storefront', type: 'web-app', ext: true, deps: ['bff'] },
  { id: 'admin-ui', type: 'web-app', int: true, deps: ['bff'] },
  { id: 'bff', deps: ['catalog', 'cart', 'orders', 'users', 'search'] },
  { id: 'catalog', ds: ['catalog-db'], deps: ['inventory'] },
  { id: 'search', ds: ['search-index'], deps: ['catalog'] },
  { id: 'cart', ds: ['redis'], deps: ['catalog', 'pricing'] },
  { id: 'pricing', deps: ['catalog'] },
  {
    id: 'orders',
    ds: ['orders-db'],
    deps: ['payments', 'inventory', 'notifications', 'users'],
  },
  { id: 'payments', xproj: ['billing:gateway'], ext: false },
  { id: 'inventory', ds: ['catalog-db'] },
  { id: 'users', ds: ['users-db'] },
  { id: 'notifications', type: 'event-handler', xproj: ['comms:email'] },
]);

export const bank16 = mk('bank', [
  { id: 'web-banking', type: 'web-app', ext: true, deps: ['api-gateway'] },
  { id: 'mobile-bff', ext: true, deps: ['api-gateway'] },
  {
    id: 'partner-api',
    type: 'api-proxy',
    int: true,
    deps: ['accounts', 'payments'],
  },
  {
    id: 'api-gateway',
    deps: ['auth', 'accounts', 'payments', 'cards', 'loans', 'statements'],
  },
  { id: 'auth', ds: ['identity-db'], deps: ['audit'] },
  { id: 'accounts', ds: ['core-db'], deps: ['ledger', 'audit'] },
  {
    id: 'payments',
    ds: ['payments-db'],
    deps: ['ledger', 'fraud', 'notifications', 'fx'],
  },
  { id: 'cards', ds: ['core-db'], deps: ['ledger', 'fraud'] },
  { id: 'loans', ds: ['loans-db'], deps: ['accounts', 'credit-score'] },
  {
    id: 'statements',
    type: 'scheduled-task',
    deps: ['ledger', 'notifications'],
  },
  { id: 'ledger', ds: ['ledger-db'], deps: ['audit'] },
  { id: 'fraud', deps: ['audit'], xproj: ['risk:scoring'] },
  { id: 'fx', xproj: ['market:rates'] },
  { id: 'credit-score', xproj: ['risk:bureau'] },
  {
    id: 'notifications',
    type: 'event-handler',
    xproj: ['comms:sms', 'comms:email'],
  },
  { id: 'audit', ds: ['audit-log'] },
]);

export const platform20 = mk('platform', [
  { id: 'portal', type: 'web-app', ext: true, deps: ['gateway'] },
  { id: 'cli-api', ext: true, deps: ['gateway'] },
  { id: 'webhooks', type: 'web-hook', ext: true, deps: ['events'] },
  {
    id: 'gateway',
    deps: [
      'auth',
      'projects',
      'builds',
      'deploys',
      'billing',
      'search',
      'teams',
    ],
  },
  { id: 'auth', ds: ['auth-db'], deps: ['teams', 'audit'] },
  { id: 'teams', ds: ['main-db'], deps: ['audit'] },
  { id: 'projects', ds: ['main-db'], deps: ['teams', 'audit', 'events'] },
  {
    id: 'builds',
    ds: ['main-db', 'artifact-store'],
    deps: ['runners', 'events', 'logs'],
  },
  { id: 'runners', deps: ['logs', 'metrics'] },
  { id: 'deploys', ds: ['main-db'], deps: ['clusters', 'events', 'logs'] },
  { id: 'clusters', xproj: ['infra:k8s-proxy'], deps: ['metrics'] },
  {
    id: 'billing',
    ds: ['billing-db'],
    deps: ['metrics', 'notify'],
    xproj: ['finance:invoices'],
  },
  { id: 'search', ds: ['search-index'], deps: ['projects'] },
  { id: 'events', type: 'event-handler', ds: ['queue'], deps: ['notify'] },
  { id: 'notify', type: 'event-handler', xproj: ['comms:email'] },
  { id: 'logs', ds: ['log-store'] },
  { id: 'metrics', ds: ['tsdb'] },
  { id: 'audit', ds: ['audit-log'] },
  { id: 'cleanup', type: 'scheduled-task', deps: ['builds', 'logs'] },
  {
    id: 'reports',
    type: 'scheduled-task',
    int: true,
    deps: ['billing', 'metrics'],
  },
]);

// A stable made-up request count per call, from 10 to 10,000 on a log scale,
// so a few calls are busy and most are quiet. Like the OpenChoreo backend,
// only calls between components and gateway entries get traffic.
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function observations(key: string): Observations[] {
  return [
    {
      requestCount: Math.round(
        Math.pow(10, 1 + 3 * hash(key) * hash(`${key}x`)),
      ),
      avgLatency: 20,
      errorCount: 0,
      p50Latency: 15,
      p90Latency: 40,
      p99Latency: 90,
      sourceNodeId: 0,
      destinationNodeId: 0,
    },
  ];
}

export function withTraffic(project: Project): Project {
  const copy: Project = JSON.parse(JSON.stringify(project));
  copy.components.forEach(component => {
    component.connections.forEach(connection => {
      if (connection.type === ConnectionType.HTTP && connection.onPlatform) {
        connection.observations = observations(component.id + connection.id);
      }
    });
    Object.values(component.services).forEach(service => {
      const gateways = service.deploymentMetadata?.gateways;
      if (gateways?.internet.isExposed) {
        gateways.internet.observations = observations(
          `${component.id}internet`,
        );
      }
      if (gateways?.intranet.isExposed) {
        gateways.intranet.observations = observations(
          `${component.id}intranet`,
        );
      }
    });
  });
  return copy;
}
