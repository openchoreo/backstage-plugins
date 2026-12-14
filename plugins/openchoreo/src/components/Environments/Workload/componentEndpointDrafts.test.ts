import type { ComponentEndpointSummary } from '@openchoreo/backstage-plugin-common';
import {
  endpointCards,
  newWorkloadEndpointName,
  endpointChangeList,
  exposedEndpointNames,
  planEndpointChanges,
  typeSwitchWarnings,
  deletedEndpointWarnings,
  secondaryOriginals,
  type EndpointPlanInput,
} from './componentEndpointDrafts';

const allowedEndpoints = [
  {
    protocols: ['HTTP'],
    ref: { kind: 'ClusterEndpointType', name: 'http-route' },
    default: true,
  },
  {
    protocols: ['HTTP'],
    ref: { kind: 'ClusterEndpointType', name: 'managed-http' },
  },
];
const ROUTE = 'ClusterEndpointType/http-route';
const MANAGED = 'ClusterEndpointType/managed-http';

const original = (
  overrides: Partial<ComponentEndpointSummary> = {},
): ComponentEndpointSummary => ({
  name: 'orders-api',
  workloadEndpoint: 'api',
  typeKind: 'ClusterEndpointType',
  typeName: 'http-route',
  visibility: ['external'],
  parameters: {},
  autoDeploy: true,
  ...overrides,
});

const input = (overrides: Partial<EndpointPlanInput>): EndpointPlanInput => ({
  mode: 'endpoints',
  endpoints: {},
  allowedEndpoints,
  choices: {},
  originals: [],
  renames: {},
  ...overrides,
});

const ops = (plan: ReturnType<typeof planEndpointChanges>) =>
  plan.map(c =>
    c.op === 'create'
      ? `create ${c.workloadEndpoint}`
      : `${c.op} ${c.original.name}`,
  );

describe('planEndpointChanges', () => {
  it('needs no call for an unchanged Endpoint', () => {
    expect(
      planEndpointChanges(
        input({
          endpoints: { api: { protocol: 'HTTP', visibility: ['external'] } },
          choices: { api: { type: ROUTE, parameters: {} } },
          originals: [original()],
        }),
      ),
    ).toEqual([]);
  });

  it('exposes every row with visibility beyond project through the default type', () => {
    const plan = input({
      endpoints: {
        legacy: { type: 'HTTP', visibility: ['external'] },
        admin: { type: 'HTTP', visibility: ['project'] },
      },
      choices: { legacy: { type: 'none' } },
    });
    expect(planEndpointChanges(plan)).toEqual([
      {
        op: 'create',
        workloadEndpoint: 'legacy',
        typeKey: ROUTE,
        visibility: ['external'],
        parameters: {},
      },
    ]);
    expect(exposedEndpointNames(plan)).toEqual(['legacy']);
  });

  it('keeps a protocol no type serves project-only on the Endpoint side', () => {
    const plan = input({
      endpoints: { raw: { protocol: 'TCP', visibility: ['external'] } },
    });
    expect(planEndpointChanges(plan)).toEqual([]);
    expect(exposedEndpointNames(plan)).toEqual([]);
  });

  it('keeps the Endpoint and leaves a deprecated row as it is until one is added for it', () => {
    const rows = {
      api: { protocol: 'HTTP', visibility: ['external'] },
      old: { protocol: 'HTTP', visibility: ['internal'] },
    };
    const choices = { api: { type: ROUTE, parameters: {} } };
    expect(
      planEndpointChanges(
        input({ endpoints: rows, choices, originals: [original()] }),
      ),
    ).toEqual([]);
    expect(
      ops(
        planEndpointChanges(
          input({
            endpoints: rows,
            choices: { ...choices, old: { type: ROUTE } },
            originals: [original()],
          }),
        ),
      ),
    ).toEqual(['create old']);
  });

  it('plans no Endpoint calls in the legacy form and keeps visibility on the workload', () => {
    const plan = input({
      mode: 'legacy',
      endpoints: {
        api: { protocol: 'HTTP', visibility: ['external'] },
        extra: { protocol: 'HTTP', visibility: ['internal'] },
      },
      choices: { api: { type: ROUTE, parameters: {} } },
      originals: [original()],
    });
    expect(planEndpointChanges(plan)).toEqual([]);
    expect(exposedEndpointNames(plan)).toEqual([]);
  });

  it('plans no Endpoint calls without a form', () => {
    const plan = input({
      mode: 'none',
      endpoints: { api: { protocol: 'HTTP', visibility: ['external'] } },
      choices: { api: { type: ROUTE } },
      originals: [original()],
    });
    expect(planEndpointChanges(plan)).toEqual([]);
    expect(exposedEndpointNames(plan)).toEqual([]);
  });

  it('keeps visibility on the workload for a row without a card', () => {
    const plan = input({
      endpoints: { api: { protocol: 'HTTP', visibility: ['external'] } },
    });
    expect(planEndpointChanges(plan)).toEqual([]);
    expect(exposedEndpointNames(plan)).toEqual([]);
  });

  it('creates an Endpoint for each row one was added for, project visibility included', () => {
    const plan = input({
      endpoints: {
        api: { protocol: 'HTTP', visibility: ['external'] },
        projectOnly: { protocol: 'HTTP', visibility: ['project'] },
        untyped: { protocol: 'HTTP', visibility: ['project'] },
      },
      choices: {
        api: { type: ROUTE },
        projectOnly: { type: ROUTE },
      },
    });
    const changes = planEndpointChanges(plan);
    expect(ops(changes)).toEqual(['create api', 'create projectOnly']);
    expect(changes[1]).toMatchObject({ visibility: ['project'] });
    expect(exposedEndpointNames(plan)).toEqual(['api', 'projectOnly']);
  });

  it('creates an Endpoint when a type is chosen for a workload endpoint', () => {
    const plan = input({
      endpoints: {
        legacy: { type: 'HTTP', visibility: ['external', 'internal'] },
      },
      choices: {
        legacy: { type: MANAGED, parameters: { requireApiKey: true } },
      },
    });
    expect(planEndpointChanges(plan)).toEqual([
      {
        op: 'create',
        workloadEndpoint: 'legacy',
        typeKey: MANAGED,
        visibility: ['external', 'internal'],
        parameters: { requireApiKey: true },
      },
    ]);
    expect(exposedEndpointNames(plan)).toEqual(['legacy']);
  });

  it('replaces an Endpoint whose type changed, deleting first', () => {
    expect(
      ops(
        planEndpointChanges(
          input({
            endpoints: { api: { protocol: 'HTTP', visibility: ['external'] } },
            choices: { api: { type: MANAGED } },
            originals: [original()],
          }),
        ),
      ),
    ).toEqual(['delete orders-api', 'create api']);
  });

  it('never deletes an Endpoint left with no visibility', () => {
    expect(
      ops(
        planEndpointChanges(
          input({
            endpoints: { api: { protocol: 'HTTP', visibility: [] } },
            choices: { api: { type: ROUTE } },
            originals: [original()],
          }),
        ),
      ),
    ).toEqual([]);
  });

  it('updates visibility, parameters and a renamed workload endpoint', () => {
    const [change] = planEndpointChanges(
      input({
        endpoints: {
          http: { protocol: 'HTTP', visibility: ['external', 'internal'] },
        },
        choices: { http: { type: ROUTE, parameters: { host: 'b' } } },
        originals: [original()],
        renames: { api: 'http' },
      }),
    );
    expect(change).toEqual(
      expect.objectContaining({
        op: 'update',
        workloadEndpoint: 'http',
        visibility: ['external', 'internal'],
        parameters: { host: 'b' },
      }),
    );
  });

  it('retires, not deletes, the Endpoint of a removed workload endpoint', () => {
    expect(
      ops(planEndpointChanges(input({ originals: [original()] }))),
    ).toEqual(['retire orders-api']);
  });

  it('retires every Endpoint of a removed workload endpoint, not only the first', () => {
    expect(
      ops(
        planEndpointChanges(
          input({
            originals: [
              original(),
              original({
                name: 'orders-api-managed',
                typeName: 'managed-http',
              }),
            ],
          }),
        ),
      ),
    ).toEqual(['retire orders-api', 'retire orders-api-managed']);
  });

  it('leaves an Endpoint retired earlier alone', () => {
    expect(
      planEndpointChanges(
        input({ originals: [original()], retired: ['orders-api'] }),
      ),
    ).toEqual([]);
  });

  it('reuses a retired Endpoint when its workload endpoint is back', () => {
    const changes = planEndpointChanges(
      input({
        endpoints: { api: { protocol: 'HTTP', visibility: ['external'] } },
        choices: { api: { type: ROUTE, parameters: {} } },
        originals: [original()],
        retired: ['orders-api'],
      }),
    );
    expect(changes).toEqual([
      expect.objectContaining({
        op: 'update',
        workloadEndpoint: 'api',
        reactivate: true,
      }),
    ]);
    expect(endpointChangeList(changes)).toEqual([
      {
        path: 'orders-api',
        type: 'new',
        newValue: 'Back with workload endpoint api',
      },
    ]);
  });
});

describe('endpointChangeList', () => {
  it('describes each call for the save confirmation', () => {
    expect(
      endpointChangeList(
        planEndpointChanges(
          input({
            endpoints: {
              api: { protocol: 'HTTP', visibility: ['external', 'internal'] },
            },
            choices: { api: { type: ROUTE, parameters: {} } },
            originals: [original()],
          }),
        ),
      ),
    ).toEqual([
      {
        path: 'orders-api.visibility',
        type: 'modified',
        oldValue: 'external',
        newValue: 'external, internal',
      },
    ]);
  });
});

describe('typeSwitchWarnings', () => {
  it('warns that a type change recreates the Endpoint, naming the new type', () => {
    expect(
      typeSwitchWarnings(
        planEndpointChanges(
          input({
            endpoints: { api: { protocol: 'HTTP', visibility: ['external'] } },
            choices: { api: { type: MANAGED, parameters: {} } },
            originals: [original()],
          }),
        ),
      ),
    ).toEqual([
      'orders-api is deleted and created again with type managed-http. It can get a different name and URL, and environments after the first lose it until it is promoted again.',
    ]);
  });

  it("doesn't warn when no Endpoint changes type", () => {
    expect(
      typeSwitchWarnings(
        planEndpointChanges(
          input({
            endpoints: {
              api: { protocol: 'HTTP', visibility: ['external', 'internal'] },
            },
            choices: { api: { type: ROUTE, parameters: {} } },
            originals: [original()],
          }),
        ),
      ),
    ).toEqual([]);
  });
});

describe('newWorkloadEndpointName', () => {
  it('counts on from the rows there are', () => {
    expect(newWorkloadEndpointName({})).toBe('endpoint-1');
    expect(newWorkloadEndpointName({ api: {} })).toBe('endpoint-2');
  });

  it('skips a name a row already has', () => {
    // endpoint-1 was removed, so the count lands on endpoint-2, still there.
    expect(newWorkloadEndpointName({ 'endpoint-2': {} })).toBe('endpoint-3');
  });

  it("skips a name another row's Endpoint routes to", () => {
    expect(newWorkloadEndpointName({ api: {} }, ['endpoint-2'])).toBe(
      'endpoint-3',
    );
  });
});

describe('endpointCards', () => {
  const old = { protocol: 'HTTP', visibility: ['external'] };
  const rows = {
    old,
    added: { protocol: 'HTTP', visibility: ['project'] },
  };

  it('leaves out unchanged workload endpoints from before Endpoints', () => {
    expect(Object.keys(endpointCards(rows, 'endpoints', { old }))).toEqual([
      'added',
    ]);
  });

  it('shows a pre-Endpoint row again once a card replaces it', () => {
    const replaced = {
      ...rows,
      old: { protocol: 'HTTP', visibility: ['project'] },
    };
    expect(Object.keys(endpointCards(replaced, 'endpoints', { old }))).toEqual([
      'old',
      'added',
    ]);
  });

  it('shows a pre-Endpoint row given an Endpoint type, even unchanged', () => {
    expect(
      Object.keys(
        endpointCards(rows, 'endpoints', { old }, { old: { type: 'x' } }),
      ),
    ).toEqual(['old', 'added']);
  });

  it('lists nothing without a form and everything in the legacy form', () => {
    expect(endpointCards(rows, 'none', { old })).toEqual({});
    expect(endpointCards(rows, 'legacy', { old })).toBe(rows);
  });
});

describe('Endpoints sharing a workload endpoint', () => {
  const mesh = original({ name: 'orders-api-mesh', visibility: ['project'] });
  const base = {
    endpoints: { api: { protocol: 'HTTP', visibility: ['external'] } },
    choices: { api: { type: ROUTE, parameters: {} } },
    originals: [original(), mesh],
  };

  it('gives every Endpoint after the first a card of its own', () => {
    expect(secondaryOriginals(base.originals, {})).toEqual(
      new Map([['api', [mesh]]]),
    );
  });

  it('plans nothing for unchanged Endpoints', () => {
    expect(planEndpointChanges(input(base))).toEqual([]);
  });

  it("updates a further Endpoint's own visibility", () => {
    const changes = planEndpointChanges(
      input({
        ...base,
        secondaries: {
          'orders-api-mesh': {
            visibility: ['project', 'namespace'],
            parameters: {},
          },
        },
      }),
    );
    expect(changes).toEqual([
      expect.objectContaining({
        op: 'update',
        original: mesh,
        workloadEndpoint: 'api',
        visibility: ['project', 'namespace'],
      }),
    ]);
  });

  it('moves every Endpoint along with a renamed workload endpoint', () => {
    const changes = planEndpointChanges(
      input({
        ...base,
        endpoints: { 'api-v2': { protocol: 'HTTP', visibility: ['external'] } },
        choices: { 'api-v2': { type: ROUTE, parameters: {} } },
        renames: { api: 'api-v2' },
      }),
    );
    expect(ops(changes).sort()).toEqual([
      'update orders-api',
      'update orders-api-mesh',
    ]);
    expect(
      changes.every(c => c.op === 'update' && c.workloadEndpoint === 'api-v2'),
    ).toBe(true);
  });

  it('deletes a further Endpoint whose card was deleted, keeping the workload endpoint', () => {
    const changes = planEndpointChanges(
      input({ ...base, deleted: ['orders-api-mesh'] }),
    );
    expect(changes).toEqual([
      { op: 'delete', original: mesh, reason: 'deleted' },
    ]);
    expect(endpointChangeList(changes)).toEqual([
      {
        path: 'orders-api-mesh',
        type: 'removed',
        oldValue: 'Deleted from every environment now',
      },
    ]);
    expect(deletedEndpointWarnings(changes)).toEqual([
      expect.stringContaining(
        'orders-api-mesh is deleted from every environment now',
      ),
    ]);
  });

  it("shows the next Endpoint on the first card once that card's Endpoint is deleted", () => {
    // The row now shows orders-api-mesh's visibility and type.
    const changes = planEndpointChanges(
      input({
        ...base,
        endpoints: { api: { protocol: 'HTTP', visibility: ['project'] } },
        deleted: ['orders-api'],
      }),
    );
    expect(ops(changes)).toEqual(['delete orders-api']);
  });

  it('retires every Endpoint once the workload endpoint goes', () => {
    expect(ops(planEndpointChanges(input({ ...base, endpoints: {} })))).toEqual(
      ['retire orders-api', 'retire orders-api-mesh'],
    );
  });
});
