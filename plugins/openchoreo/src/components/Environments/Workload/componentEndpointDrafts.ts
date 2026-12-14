import {
  NO_ENDPOINT,
  endpointTypeKey,
  endpointVisibilities,
  parseEndpointTypeKey,
  resolveEndpointType,
  type AllowedEndpointTypeEntry,
  type ComponentEndpointSummary,
  type EndpointExposureChoice,
  type EndpointExposures,
  type ExposableEndpoint,
} from '@openchoreo/backstage-plugin-common';
import {
  deepCompareObjects,
  type Change,
} from '@openchoreo/backstage-plugin-react';

/**
 * The form of the configure page's Endpoints tab, decided by the component's
 * ComponentType:
 * - `legacy`, for a type annotated `openchoreo.dev/legacy-endpoints: "true"`:
 *   the workload endpoint editor, with visibility on the workload
 *   (deprecated), served by the type's own templated routes;
 * - `endpoints`, for a type with `allowedEndpoints`: one card per endpoint,
 *   whose visibility, project included, is carried by an Endpoint;
 * - `none`, for a type with neither: no form, and saving changes no
 *   Endpoints.
 */
export type EndpointFormMode = 'endpoints' | 'legacy' | 'none';

/**
 * A name for a new workload endpoint: `endpoint-<n>`, counting on from the
 * rows there are, skipping any name already in use. Taken names include rows
 * the tab doesn't list (from before Endpoints) and the workload endpoints the
 * component's Endpoints route to, so a new row never replaces a row or takes
 * over another row's Endpoint.
 */
export function newWorkloadEndpointName(
  endpoints: Record<string, unknown>,
  taken: Iterable<string> = [],
): string {
  const used = new Set([...Object.keys(endpoints), ...taken]);
  let n = Object.keys(endpoints).length + 1;
  while (used.has(`endpoint-${n}`)) n += 1;
  return `endpoint-${n}`;
}

/**
 * The endpoints the Endpoints tab lists, as the form decides: in the
 * Endpoints form one card per endpoint, except workload endpoints from
 * before Endpoints that are still as loaded (their visibility stays on the
 * workload until a card replaces them); none without a form; every workload
 * endpoint in the legacy form. A row from before Endpoints that has been
 * given an Endpoint type, as a new Endpoint written in YAML can, is listed
 * even when it's still as loaded, since saving creates its Endpoint.
 */
export function endpointCards<T extends ExposableEndpoint>(
  endpoints: Record<string, T>,
  mode: EndpointFormMode | undefined,
  deprecatedRows: Record<string, ExposableEndpoint> | undefined,
  choices?: Record<string, unknown>,
): Record<string, T> {
  if (mode === 'none') return {};
  if (mode !== 'endpoints' || !deprecatedRows) return endpoints;
  return Object.fromEntries(
    Object.entries(endpoints).filter(
      ([name, endpoint]) =>
        !deprecatedRows[name] ||
        !!choices?.[name] ||
        JSON.stringify(deprecatedRows[name]) !== JSON.stringify(endpoint),
    ),
  );
}

/**
 * The Endpoint type a row is exposed through: the type chosen for it, which
 * its Endpoint, a release line's draft, or the card's editor sets, falling
 * back to the protocol's default when that type is no longer allowed.
 * NO_ENDPOINT for a row without a choice: a workload endpoint that still
 * carries visibility beyond project from before Endpoints, and has no card,
 * keeps it on the workload.
 */
export function rowEndpointType(
  endpoint: ExposableEndpoint,
  allowedEndpoints: AllowedEndpointTypeEntry[],
  choice: EndpointExposureChoice | undefined,
): string {
  return choice
    ? resolveEndpointType(endpoint, allowedEndpoints, choice)
    : NO_ENDPOINT;
}

/**
 * The calls that save a component's Endpoints from its configure page. In
 * the Endpoints form each workload endpoint is exposed through at most one
 * Endpoint, of the type chosen in its row; the Endpoint carries the row's
 * visibilities, project included. A changed type replaces the Endpoint, since
 * its type is immutable. A removed workload endpoint retires its Endpoint
 * rather than deleting it: environments still running a release with the
 * workload endpoint keep its routes until the release without it is promoted
 * there (openchoreo review finding F19).
 */
export type EndpointChange =
  | {
      op: 'create';
      workloadEndpoint: string;
      typeKey: string;
      visibility: string[];
      parameters: Record<string, unknown>;
    }
  | {
      op: 'update';
      original: ComponentEndpointSummary;
      workloadEndpoint: string;
      visibility: string[];
      parameters: Record<string, unknown>;
      /** A retired Endpoint whose workload endpoint is back: route to it again. */
      reactivate?: boolean;
    }
  | {
      op: 'retire';
      original: ComponentEndpointSummary;
    }
  | {
      op: 'delete';
      original: ComponentEndpointSummary;
      /**
       * typeChanged: replaced, since a type is immutable. deleted: its card
       * was deleted while another Endpoint still exposes its workload
       * endpoint, so the workload endpoint stays and nothing in a release
       * could retire it.
       */
      reason: 'typeChanged' | 'deleted';
      /** For a type change, the type the Endpoint is created again with. */
      newTypeKey?: string;
    };

export interface EndpointPlanInput {
  mode: EndpointFormMode;
  /** The workload endpoints as edited, visibility included. */
  endpoints: Record<string, ExposableEndpoint>;
  allowedEndpoints: AllowedEndpointTypeEntry[];
  /** The Endpoint type chosen per workload endpoint, by current name. */
  choices: EndpointExposures;
  /** The component's Endpoints as on the server. */
  originals: ComponentEndpointSummary[];
  /** Workload endpoints renamed on the page: old name → new name. */
  renames: Record<string, string>;
  /**
   * Endpoints already retired: their workload endpoint was gone when the page
   * loaded. Saving doesn't retire them again; a row by that name reuses them.
   */
  retired?: string[];
  /**
   * The visibility and parameters edited for each Endpoint that shares its
   * workload endpoint with the row's first Endpoint, by Endpoint name. One
   * without an entry is as on the server.
   */
  secondaries?: Record<string, SecondaryEndpointEdit>;
  /** Endpoints whose card was deleted while their workload endpoint stays. */
  deleted?: string[];
}

/**
 * What a card edits of an Endpoint that shares its workload endpoint with
 * another: the Endpoint's own visibility and parameters. The workload
 * endpoint's fields (name, port, protocol) are the row's, shared by every
 * card on it.
 */
export interface SecondaryEndpointEdit {
  visibility: string[];
  parameters: Record<string, unknown>;
}

function originalTypeKey(original: ComponentEndpointSummary): string {
  return endpointTypeKey({ kind: original.typeKind, name: original.typeName });
}

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every(v => b.includes(v));
}

/** The workload endpoint an original Endpoint belongs to after renames. */
export function currentEndpointName(
  original: ComponentEndpointSummary,
  renames: Record<string, string>,
): string {
  return renames[original.workloadEndpoint] ?? original.workloadEndpoint;
}

/**
 * The Endpoint each workload endpoint's own card shows: the first of the
 * component's Endpoints routing to it, skipping those whose card was
 * deleted. Any further Endpoint on the same workload endpoint gets a card
 * of its own (see `secondaryOriginals`).
 */
export function primaryOriginals(
  originals: ComponentEndpointSummary[],
  renames: Record<string, string>,
  deleted: Iterable<string> = [],
): Map<string, ComponentEndpointSummary> {
  const gone = new Set(deleted);
  const primary = new Map<string, ComponentEndpointSummary>();
  for (const original of originals) {
    if (gone.has(original.name)) continue;
    const name = currentEndpointName(original, renames);
    if (!primary.has(name)) primary.set(name, original);
  }
  return primary;
}

/**
 * The further Endpoints on each workload endpoint, after the one its own
 * card shows: several Endpoints can expose one workload endpoint, and each
 * is a card of its own under the first. Deleted ones are left out.
 */
export function secondaryOriginals(
  originals: ComponentEndpointSummary[],
  renames: Record<string, string>,
  deleted: Iterable<string> = [],
): Map<string, ComponentEndpointSummary[]> {
  const gone = new Set(deleted);
  const primary = primaryOriginals(originals, renames, gone);
  const secondary = new Map<string, ComponentEndpointSummary[]>();
  for (const original of originals) {
    if (gone.has(original.name)) continue;
    const name = currentEndpointName(original, renames);
    if (primary.get(name) === original) continue;
    secondary.set(name, [...(secondary.get(name) ?? []), original]);
  }
  return secondary;
}

/** The Endpoint type key of a component's Endpoint. */
export function endpointOriginalTypeKey(
  original: ComponentEndpointSummary,
): string {
  return originalTypeKey(original);
}

/**
 * The workload endpoints exposed through an Endpoint after saving, whose
 * visibility the Endpoint carries rather than the workload. None outside
 * the Endpoints form.
 */
export function exposedEndpointNames(input: EndpointPlanInput): string[] {
  if (input.mode !== 'endpoints') return [];
  return Object.entries(input.endpoints)
    .filter(
      ([name, endpoint]) =>
        endpointVisibilities(endpoint).length > 0 &&
        rowEndpointType(
          endpoint,
          input.allowedEndpoints,
          input.choices[name],
        ) !== NO_ENDPOINT,
    )
    .map(([name]) => name);
}

/**
 * Plans the Endpoint calls that bring the server in line with the page:
 * deletes first, so a replacement never clashes with what it replaces, then
 * updates and creates. Only the Endpoints form plans any: the legacy form
 * keeps visibility on the workload, and without a form nothing changes.
 */
export function planEndpointChanges(
  input: EndpointPlanInput,
): EndpointChange[] {
  if (input.mode !== 'endpoints') return [];
  const deletes: EndpointChange[] = [];
  const updates: EndpointChange[] = [];
  const creates: EndpointChange[] = [];
  const deleted = new Set(input.deleted ?? []);
  const primary = primaryOriginals(input.originals, input.renames, deleted);

  const retired = new Set(input.retired ?? []);
  // Every Endpoint of a removed workload endpoint is retired, not only the
  // one its row showed: one left as it is would keep auto deploy on, and the
  // controller would keep it bound in the first environment to a port the
  // new release no longer serves.
  const retires: EndpointChange[] = [];
  for (const original of input.originals) {
    const name = currentEndpointName(original, input.renames);
    if (deleted.has(original.name)) {
      deletes.push({ op: 'delete', original, reason: 'deleted' });
      continue;
    }
    if (!input.endpoints[name]) {
      if (!retired.has(original.name)) {
        retires.push({ op: 'retire', original });
      }
      continue;
    }
    if (primary.get(name) === original) continue;
    // A further Endpoint on the workload endpoint: its own visibility and
    // parameters, and the workload endpoint's name if it was renamed.
    const edit = input.secondaries?.[original.name];
    const visibility = edit?.visibility ?? original.visibility;
    const parameters = edit?.parameters ?? original.parameters ?? {};
    if (
      !sameSet(visibility, original.visibility) ||
      deepCompareObjects(original.parameters ?? {}, parameters).length > 0 ||
      name !== original.workloadEndpoint
    ) {
      updates.push({
        op: 'update',
        original,
        workloadEndpoint: name,
        visibility,
        parameters,
      });
    }
  }

  for (const [name, endpoint] of Object.entries(input.endpoints)) {
    const visibility = endpointVisibilities(endpoint);
    const typeKey = rowEndpointType(
      endpoint,
      input.allowedEndpoints,
      input.choices[name],
    );
    const parameters = input.choices[name]?.parameters ?? {};
    const want = visibility.length > 0 && typeKey !== NO_ENDPOINT;
    const original = primary.get(name);

    if (!original) {
      if (want) {
        creates.push({
          op: 'create',
          workloadEndpoint: name,
          typeKey,
          visibility,
          parameters,
        });
      }
      continue;
    }
    // An Endpoint always carries at least one visibility (the card and the
    // YAML tab require one), so a row without any leaves its Endpoint as it
    // is rather than deleting it: a delete would take it out of every
    // environment at once, where a visibility change goes with the release.
    if (!want) continue;
    if (originalTypeKey(original) !== typeKey) {
      deletes.push({
        op: 'delete',
        original,
        reason: 'typeChanged',
        newTypeKey: typeKey,
      });
      creates.push({
        op: 'create',
        workloadEndpoint: name,
        typeKey,
        visibility,
        parameters,
      });
      continue;
    }
    const reactivate = retired.has(original.name);
    if (
      reactivate ||
      !sameSet(visibility, original.visibility) ||
      deepCompareObjects(original.parameters ?? {}, parameters).length > 0 ||
      name !== original.workloadEndpoint
    ) {
      updates.push({
        op: 'update',
        original,
        workloadEndpoint: name,
        visibility,
        parameters,
        ...(reactivate && { reactivate }),
      });
    }
  }
  return [...deletes, ...retires, ...updates, ...creates];
}

const DELETE_REASONS = {
  typeChanged: 'Replaced (endpoint type changed)',
  deleted: 'Deleted from every environment now',
};

const RETIRED =
  'Removed with its workload endpoint, from each environment as the release without it is deployed there';

/**
 * Warnings for Endpoints the save replaces because their type changed. A
 * type can't change in place, so the Endpoint is deleted and created again:
 * the old one still holds its name while it is being deleted, so the new one
 * can get another name, and with it another URL, and every environment but
 * the first loses the Endpoint until it is promoted again.
 */
export function typeSwitchWarnings(changes: EndpointChange[]): string[] {
  const warnings: string[] = [];
  for (const change of changes) {
    if (change.op !== 'delete' || change.reason !== 'typeChanged') continue;
    const newType = change.newTypeKey
      ? `with type ${parseEndpointTypeKey(change.newTypeKey).name}`
      : 'with its new type';
    warnings.push(
      `${change.original.name} is deleted and created again ${newType}. ` +
        `It can get a different name and URL, and environments after the ` +
        `first lose it until it is promoted again.`,
    );
  }
  return warnings;
}

/**
 * Warnings for Endpoints whose card was deleted while another Endpoint still
 * exposes their workload endpoint: the workload endpoint stays in the
 * release, so the Endpoint can't leave environment by environment and is
 * deleted from all of them at once.
 */
export function deletedEndpointWarnings(changes: EndpointChange[]): string[] {
  return changes.flatMap(change =>
    change.op === 'delete' && change.reason === 'deleted'
      ? [
          `${change.original.name} is deleted from every environment now. ` +
            `Another Endpoint still exposes its workload endpoint, so it ` +
            `doesn't leave with a release.`,
        ]
      : [],
  );
}

/** The planned Endpoint calls, as the save confirmation lists them. */
export function endpointChangeList(changes: EndpointChange[]): Change[] {
  const list: Change[] = [];
  for (const change of changes) {
    switch (change.op) {
      case 'create':
        list.push({
          path: `new Endpoint for ${change.workloadEndpoint}`,
          type: 'new',
          newValue: `${
            parseEndpointTypeKey(change.typeKey).name
          } · ${change.visibility.join(', ')}`,
        });
        break;
      case 'delete':
        list.push({
          path: change.original.name,
          type: 'removed',
          oldValue: DELETE_REASONS[change.reason],
        });
        break;
      case 'retire':
        list.push({
          path: change.original.name,
          type: 'removed',
          oldValue: RETIRED,
        });
        break;
      case 'update': {
        const { original } = change;
        const label = original.name;
        if (change.reactivate) {
          list.push({
            path: label,
            type: 'new',
            newValue: `Back with workload endpoint ${change.workloadEndpoint}`,
          });
        }
        if (change.workloadEndpoint !== original.workloadEndpoint) {
          list.push({
            path: `${label}.workloadEndpoint`,
            type: 'modified',
            oldValue: original.workloadEndpoint,
            newValue: change.workloadEndpoint,
          });
        }
        if (!sameSet(change.visibility, original.visibility)) {
          list.push({
            path: `${label}.visibility`,
            type: 'modified',
            oldValue: original.visibility.join(', '),
            newValue: change.visibility.join(', '),
          });
        }
        for (const diff of deepCompareObjects(
          original.parameters ?? {},
          change.parameters,
        )) {
          list.push({ ...diff, path: `${label}.parameters.${diff.path}` });
        }
        break;
      }
      default:
        break;
    }
  }
  return list;
}
