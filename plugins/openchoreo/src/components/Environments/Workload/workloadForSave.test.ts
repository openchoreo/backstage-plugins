import type { WorkloadResource } from '@openchoreo/backstage-plugin-common';
import { deepCompareObjects } from '@openchoreo/backstage-plugin-react';
import { workloadSaveComparison } from './workloadForSave';

const workload = (
  visibility: string[],
  image = 'ghcr.io/example/greeter:v1',
): WorkloadResource =>
  ({
    metadata: { name: 'tp-a-workload' },
    spec: {
      container: { image },
      endpoints: {
        api: { type: 'HTTP', port: 9090, visibility },
      },
    },
  } as unknown as WorkloadResource);

const diff = (c: ReturnType<typeof workloadSaveComparison>) =>
  deepCompareObjects(c.before ?? {}, c.after ?? {});

describe('workloadSaveComparison', () => {
  it('lists no workload change for a visibility edit on a row exposed through an Endpoint', () => {
    const server = workload(['project']);
    // The form shows the Endpoint's visibility merged into the row.
    const baseline = workload(['project', 'namespace', 'external']);
    const form = workload(['project', 'external']);

    expect(
      diff(workloadSaveComparison(server, baseline, form, ['api'])),
    ).toEqual([]);
  });

  it('still lists a real workload change next to an Endpoint visibility edit', () => {
    const server = workload(['project']);
    const baseline = workload(['project', 'namespace']);
    const form = workload(['project'], 'ghcr.io/example/greeter:v2');

    const changes = diff(
      workloadSaveComparison(server, baseline, form, ['api']),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].path).toContain('image');
  });

  it('keeps every visibility in the legacy form, where no row is exposed through an Endpoint', () => {
    const server = workload(['project', 'namespace']);
    const form = workload(['project', 'namespace', 'external']);

    const changes = diff(workloadSaveComparison(server, server, form, []));
    expect(changes.map(c => c.path).join(' ')).toContain('visibility');
  });

  it('writes only project scope for a new workload whose row is exposed through an Endpoint', () => {
    const { after } = workloadSaveComparison(
      null,
      null,
      workload(['project', 'external']),
      ['api'],
    );
    expect(after?.spec?.endpoints?.api?.visibility).toEqual(['project']);
  });
});
