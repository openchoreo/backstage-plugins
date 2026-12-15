import {
  workloadEndpointsForSave,
  type WorkloadResource,
} from '@openchoreo/backstage-plugin-common';

/**
 * The workload with the given rows' visibilities beyond project dropped
 * (their Endpoints carry them, and the rows keep the project scope of the
 * saved workload) and protocol set on every row. In the legacy form no row
 * is exposed through an Endpoint, so all visibility is kept.
 */
export function workloadForSave(
  resource: WorkloadResource | null,
  exposedThroughEndpoint: string[],
  saved?: WorkloadResource | null,
): WorkloadResource | null {
  const endpoints = resource?.spec?.endpoints;
  if (!resource || !endpoints) return resource;
  return {
    ...resource,
    spec: {
      ...resource.spec,
      endpoints: workloadEndpointsForSave(
        endpoints,
        exposedThroughEndpoint,
        saved?.spec?.endpoints ?? {},
      ),
    },
  } as WorkloadResource;
}

/**
 * The two workloads the save compares: the server copy and the form as it
 * would be written. The save confirmation lists the difference between them,
 * so it shows only what the save writes, never the visibility of rows exposed
 * through an Endpoint (their Endpoint carries it). A new workload has no
 * server copy, so the form's baseline stands in for it.
 */
export function workloadSaveComparison(
  server: WorkloadResource | null,
  formBaseline: WorkloadResource | null,
  form: WorkloadResource | null,
  exposedThroughEndpoint: string[],
): { before: WorkloadResource | null; after: WorkloadResource | null } {
  return {
    before: server ? workloadForSave(server, []) : formBaseline,
    after: workloadForSave(
      workloadForSave(form, exposedThroughEndpoint, server),
      [],
    ),
  };
}
