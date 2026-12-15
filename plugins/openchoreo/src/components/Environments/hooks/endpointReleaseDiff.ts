/**
 * One of the component's own Endpoints that a promotion from the
 * environment ahead changes in the environment behind: the one a promotion
 * or a drift check compares.
 */
export interface EndpointReleaseChange {
  /** The Endpoint's name. */
  name: string;
  /** The release the environment behind runs; unset when it has none. */
  fromRelease?: string;
  /** The release the environment ahead runs; unset when `removed`. */
  toRelease?: string;
  /**
   * The Endpoint is marked deleted and still bound in the environment
   * behind: the promotion removes it from there.
   */
  removed?: boolean;
}

/**
 * What promoting from the environment ahead (`source`) changes about the
 * component's own Endpoints in the environment behind (`target`), by
 * Endpoint name:
 * - an Endpoint the source runs another release of moves to that release;
 * - an Endpoint marked deleted (`deleted`) that the target still has bound
 *   and the source doesn't is removed, as a promotion unbinds it. Its
 *   removal may have failed on an earlier promotion; until it's gone, the
 *   target isn't caught up.
 * An Endpoint marked deleted is never carried along, even while the source
 * still has it bound, and other Endpoints not deployed in the source don't
 * count, as a promotion leaves them be.
 */
export function endpointReleaseChanges(
  source: Record<string, string> | undefined,
  target: Record<string, string> | undefined,
  deleted: readonly string[] = [],
): EndpointReleaseChange[] {
  const there = source ?? {};
  const here = target ?? {};
  const gone = new Set(deleted);
  const moved = Object.entries(there)
    .filter(([name, release]) => !gone.has(name) && here[name] !== release)
    .map(([name, release]) => ({
      name,
      ...(here[name] && { fromRelease: here[name] }),
      toRelease: release,
    }));
  const removed = Object.entries(here)
    .filter(([name]) => gone.has(name) && !(name in there))
    .map(([name, release]) => ({
      name,
      fromRelease: release,
      removed: true,
    }));
  return [...moved, ...removed];
}

/** The Endpoints either environment lists as marked deleted. */
export function deletedEndpointsOf(
  ...environments: ({ deletedEndpoints?: string[] } | undefined)[]
): string[] {
  return [...new Set(environments.flatMap(env => env?.deletedEndpoints ?? []))];
}

type Spec = Record<string, unknown> & {
  endpointType?: { kind?: string; name?: string; spec?: unknown };
};

const specOf = (release: Record<string, unknown> | undefined): Spec =>
  ((release?.spec as Spec | undefined) ?? {}) as Spec;

/**
 * The fields of an EndpointRelease a developer sets on the Endpoint: its
 * type by reference, visibility, backends, schema and parameters. The
 * EndpointType template frozen on the release is left out; see
 * `endpointTypeTemplateChanged`.
 */
export function endpointOwnFields(
  release: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const spec = specOf(release);
  const type = spec.endpointType;
  return {
    ...(type && {
      endpointType: [type.kind, type.name].filter(Boolean).join('/'),
    }),
    ...(spec.visibility !== undefined && { visibility: spec.visibility }),
    ...(spec.backendRefs !== undefined && { backendRefs: spec.backendRefs }),
    ...(spec.schema !== undefined && { schema: spec.schema }),
    ...(spec.parameters !== undefined && { parameters: spec.parameters }),
  };
}

/**
 * Whether the EndpointType template frozen on two releases differs, which
 * the Endpoint's own fields don't show: an edit to the type cuts a new
 * release of every Endpoint of that type.
 */
export function endpointTypeTemplateChanged(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
): boolean {
  return (
    JSON.stringify(specOf(a).endpointType?.spec ?? null) !==
    JSON.stringify(specOf(b).endpointType?.spec ?? null)
  );
}

/** The type an EndpointRelease was cut from, as `Kind name`, for messages. */
export function endpointTypeLabel(
  release: Record<string, unknown> | undefined,
): string {
  const type = specOf(release).endpointType;
  return [type?.kind, type?.name].filter(Boolean).join(' ') || 'EndpointType';
}
