import type { ResourceEnvironment } from '../../api/OpenChoreoClientApi';
import {
  deriveResourceEnvBadgeLabel,
  deriveResourceEnvBadgeStatus,
} from './badgeStatus';

const env = (overrides: Partial<ResourceEnvironment> = {}) =>
  ({ name: 'development', ...overrides } as ResourceEnvironment);

describe('deriveResourceEnvBadgeStatus', () => {
  it.each([
    [{}, 'not-deployed'],
    [{ bindingName: 'b', status: 'Ready' }, 'active'],
    [{ bindingName: 'b', status: 'Failed' }, 'failed'],
    [{ bindingName: 'b', status: 'NotReady' }, 'pending'],
    [{ bindingName: 'b' }, 'unknown'],
  ] as const)('maps %j to %s', (overrides, expected) => {
    expect(deriveResourceEnvBadgeStatus(env(overrides))).toBe(expected);
  });

  it('does not report a Ready binding as active while the resource is deleting', () => {
    expect(
      deriveResourceEnvBadgeStatus(
        env({ bindingName: 'b', status: 'Ready' }),
        true,
      ),
    ).toBe('pending');
  });

  it('keeps an unbound env as not-deployed while the resource is deleting', () => {
    expect(deriveResourceEnvBadgeStatus(env(), true)).toBe('not-deployed');
  });
});

describe('deriveResourceEnvBadgeLabel', () => {
  it('labels a bound env as Deleting while the resource is deleting', () => {
    expect(deriveResourceEnvBadgeLabel(env({ bindingName: 'b' }), true)).toBe(
      'Deleting',
    );
  });

  it('uses the default label otherwise', () => {
    expect(deriveResourceEnvBadgeLabel(env({ bindingName: 'b' }))).toBe(
      undefined,
    );
    expect(deriveResourceEnvBadgeLabel(env(), true)).toBe(undefined);
  });
});
