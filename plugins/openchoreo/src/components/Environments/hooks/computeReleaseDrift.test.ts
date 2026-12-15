import { computeReleaseDrift } from './computeReleaseDrift';
import type { Environment } from './useEnvironmentData';

function makeEnv(
  overrides: Partial<Environment> & { name: string },
): Environment {
  return {
    name: overrides.name,
    deployment: overrides.deployment ?? { status: 'Ready' },
    endpoints: overrides.endpoints ?? [],
    promotionTargets: overrides.promotionTargets,
    ...(overrides.endpointReleases && {
      endpointReleases: overrides.endpointReleases,
    }),
    ...(overrides.deletedEndpoints && {
      deletedEndpoints: overrides.deletedEndpoints,
    }),
  };
}

describe('computeReleaseDrift', () => {
  it('returns no drift when env has no releaseName', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'staging' }],
    });
    const staging = makeEnv({ name: 'staging' });
    expect(computeReleaseDrift(staging, [dev, staging])).toEqual({
      isBehind: false,
      aheadUpstreams: [],
    });
  });

  it('returns no drift for root env (no upstream)', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'staging' }],
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-7' },
    });
    expect(computeReleaseDrift(dev, [dev, staging])).toEqual({
      isBehind: false,
      aheadUpstreams: [],
    });
  });

  it('returns no drift when upstream releaseName matches', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'staging' }],
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-7' },
    });
    expect(computeReleaseDrift(staging, [dev, staging])).toEqual({
      isBehind: false,
      aheadUpstreams: [],
    });
  });

  it('marks env as behind when upstream is on a different release', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'staging' }],
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-5' },
    });
    expect(computeReleaseDrift(staging, [dev, staging])).toEqual({
      isBehind: true,
      aheadUpstreams: [{ envName: 'dev', releaseName: 'rel-7' }],
    });
  });

  it('lists only mismatched upstreams when there are several', () => {
    const a = makeEnv({
      name: 'a',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'prod' }],
    });
    const b = makeEnv({
      name: 'b',
      deployment: { releaseName: 'rel-5' },
      promotionTargets: [{ name: 'prod' }],
    });
    const c = makeEnv({
      name: 'c',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'prod' }],
    });
    const prod = makeEnv({
      name: 'prod',
      deployment: { releaseName: 'rel-5' },
    });
    const result = computeReleaseDrift(prod, [a, b, c, prod]);
    expect(result.isBehind).toBe(true);
    // a and c have rel-7 (mismatched); b has rel-5 (matches prod).
    expect(result.aheadUpstreams.map(u => u.envName).sort()).toEqual([
      'a',
      'c',
    ]);
  });

  it('ignores upstreams without a releaseName', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: {},
      promotionTargets: [{ name: 'staging' }],
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-7' },
    });
    expect(computeReleaseDrift(staging, [dev, staging])).toEqual({
      isBehind: false,
      aheadUpstreams: [],
    });
  });

  it('marks env as behind when only one of its Endpoints is on another release', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'staging' }],
      endpointReleases: { 'tp-a-api': 'tp-a-api-2' },
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-7' },
      endpointReleases: { 'tp-a-api': 'tp-a-api-1' },
    });
    expect(computeReleaseDrift(staging, [dev, staging])).toEqual({
      isBehind: true,
      aheadUpstreams: [
        {
          envName: 'dev',
          endpoints: [{ name: 'tp-a-api', releaseName: 'tp-a-api-2' }],
        },
      ],
    });
  });

  it('lists both the component release and the Endpoints an upstream is ahead on', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'staging' }],
      endpointReleases: { 'tp-a-api': 'tp-a-api-2' },
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-5' },
    });
    expect(computeReleaseDrift(staging, [dev, staging]).aheadUpstreams).toEqual(
      [
        {
          envName: 'dev',
          releaseName: 'rel-7',
          endpoints: [{ name: 'tp-a-api', releaseName: 'tp-a-api-2' }],
        },
      ],
    );
  });

  it('ignores Endpoints the upstream has not deployed', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-7' },
      promotionTargets: [{ name: 'staging' }],
      endpointReleases: {},
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-7' },
      endpointReleases: { 'tp-a-api': 'tp-a-api-1' },
    });
    expect(computeReleaseDrift(staging, [dev, staging]).isBehind).toBe(false);
  });

  it('marks env as behind while it still has a deleted Endpoint bound that the upstream does not', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-8' },
      promotionTargets: [{ name: 'staging' }],
      endpointReleases: {},
      deletedEndpoints: ['tp-a-ws'],
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-8' },
      endpointReleases: { 'tp-a-ws': 'tp-a-ws-1' },
      deletedEndpoints: ['tp-a-ws'],
    });
    expect(computeReleaseDrift(staging, [dev, staging])).toEqual({
      isBehind: true,
      aheadUpstreams: [
        { envName: 'dev', endpoints: [{ name: 'tp-a-ws', removed: true }] },
      ],
    });
  });

  it('does not mark env as behind for a deleted Endpoint only the upstream still has bound', () => {
    const dev = makeEnv({
      name: 'dev',
      deployment: { releaseName: 'rel-8' },
      promotionTargets: [{ name: 'staging' }],
      endpointReleases: { 'tp-a-ws': 'tp-a-ws-1' },
      deletedEndpoints: ['tp-a-ws'],
    });
    const staging = makeEnv({
      name: 'staging',
      deployment: { releaseName: 'rel-8' },
      endpointReleases: {},
    });
    expect(computeReleaseDrift(staging, [dev, staging]).isBehind).toBe(false);
  });
});
