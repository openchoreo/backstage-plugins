import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Entity } from '@backstage/catalog-model';
import { useApi } from '@backstage/core-plugin-api';
import {
  endpointTypeKey,
  exposableVisibilities,
  parseEndpointTypeKey,
  toStoredReleaseLine,
  type AllowedEndpointTypeEntry,
  type ComponentEndpointInput,
  type ComponentEndpointSummary,
  type EndpointExposureChoice,
  type EndpointExposures,
  type ExposableEndpoint,
} from '@openchoreo/backstage-plugin-common';
import { openChoreoClientApiRef } from '../../../../api/OpenChoreoClientApi';
import { getErrorMessage } from '../../../../utils/errorUtils';
import {
  currentEndpointName,
  planEndpointChanges,
  primaryOriginals,
  secondaryOriginals,
  type EndpointFormMode,
  type SecondaryEndpointEdit,
} from '../componentEndpointDrafts';

export interface ComponentEndpointsState {
  /** The release line whose Endpoints these are; undefined for the main line. */
  releaseLine?: string;
  loading: boolean;
  loadError: string | null;
  allowedEndpoints: AllowedEndpointTypeEntry[];
  /** The component's Endpoints as on the server. */
  originals: ComponentEndpointSummary[];
  /**
   * How many of the rows were prefilled from the main line's Endpoints: on a
   * release line without Endpoints of its own, its rows start from the
   * generator's drafts, which are created for the line on save. 0 otherwise.
   */
  draftedFromMain: number;
  /** The Endpoint type chosen per workload endpoint, by current name. */
  choices: EndpointExposures;
  renames: Record<string, string>;
  /**
   * The form the Endpoints tab shows, set by the ComponentType: legacy when
   * it's annotated `openchoreo.dev/legacy-endpoints: "true"`, the Endpoints
   * form when it has `allowedEndpoints`, and none otherwise. Legacy until the
   * ComponentType has been read, since the legacy form saves no Endpoint
   * changes.
   */
  mode: EndpointFormMode;
  /**
   * Workload endpoints from before Endpoints: they carry visibility beyond
   * project on the workload but have no Endpoint. The Endpoints form shows
   * no card for them while they're as loaded, and saving leaves them as
   * they are.
   */
  deprecatedRows: Record<string, ExposableEndpoint>;
  /**
   * The component's Endpoints already retired: their workload endpoint was
   * gone when the page loaded. Each is unbound as the release without it
   * reaches an environment, and is deleted with the component or line.
   */
  retired: string[];
  /**
   * The visibility and parameters edited for each Endpoint that shares its
   * workload endpoint with the row's first Endpoint, by Endpoint name.
   */
  secondaries: Record<string, SecondaryEndpointEdit>;
  /** Endpoints whose card was deleted while their workload endpoint stays. */
  deleted: string[];
  /** Records the edits of an Endpoint that shares its workload endpoint. */
  setSecondary: (endpointName: string, edit: SecondaryEndpointEdit) => void;
  /**
   * Deletes the card of an Endpoint that shares its workload endpoint: the
   * Endpoint is deleted on save, and the workload endpoint stays.
   */
  deleteEndpoint: (endpointName: string) => void;
  /**
   * Deletes the card a workload endpoint's first Endpoint is shown on. When
   * another Endpoint shares the workload endpoint, the first is deleted on
   * save, the next takes its place on the card, and the visibility the row
   * should show is returned: the workload endpoint stays. Returns undefined
   * when no other Endpoint shares it, and the row should go.
   */
  removeCard: (workloadEndpoint: string) => string[] | undefined;
  setChoice: (workloadEndpoint: string, choice: EndpointExposureChoice) => void;
  /** Puts back a row's earlier choice, or none, when its edit is cancelled. */
  restoreChoice: (
    workloadEndpoint: string,
    choice: EndpointExposureChoice | undefined,
  ) => void;
  /** Keeps a renamed workload endpoint's Endpoint and choice. */
  renameWorkloadEndpoint: (from: string, to: string) => void;
  /**
   * The workload endpoints as the page edits them: each one exposed through
   * an Endpoint shows that Endpoint's visibility, which the workload itself
   * no longer carries. The legacy form shows the workload as it is.
   */
  prepare: <T extends ExposableEndpoint>(
    endpoints: Record<string, T>,
  ) => Record<string, T>;
  /**
   * Saves the planned Endpoint calls. Each saved call becomes the new
   * baseline, so after a failure only what is left stays pending; the error
   * names the Endpoint that failed. `firstEnvironment` is where an
   * auto-deploying component's new release goes: a retired Endpoint is
   * unbound there now, and elsewhere when that release is promoted.
   */
  apply: (
    endpoints: Record<string, ExposableEndpoint>,
    autoDeploy: boolean,
    firstEnvironment?: string,
  ) => Promise<void>;
}

const EMPTY: AllowedEndpointTypeEntry[] = [];

/**
 * Loads a component's own Endpoints and stages changes to them: those of its
 * main line, or of the release line given in options, so a line's configure
 * page manages only the line's Endpoints.
 */
export function useComponentEndpoints(
  entity: Entity,
  options: { skip?: boolean; releaseLine?: string } = {},
): ComponentEndpointsState {
  const client = useApi(openChoreoClientApiRef);
  const releaseLine = options.releaseLine;
  const [loading, setLoading] = useState(!options.skip);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [allowedEndpoints, setAllowedEndpoints] =
    useState<AllowedEndpointTypeEntry[]>(EMPTY);
  const [originals, setOriginals] = useState<ComponentEndpointSummary[]>([]);
  const [drafts, setDrafts] = useState<ComponentEndpointInput[]>([]);
  const [choices, setChoices] = useState<EndpointExposures>({});
  const [renames, setRenames] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<EndpointFormMode>('legacy');
  const [deprecatedRows, setDeprecatedRows] = useState<
    Record<string, ExposableEndpoint>
  >({});
  const [retired, setRetired] = useState<string[]>([]);
  const [secondaries, setSecondaries] = useState<
    Record<string, SecondaryEndpointEdit>
  >({});
  const [deleted, setDeleted] = useState<string[]>([]);

  useEffect(() => {
    if (options.skip) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    const line = toStoredReleaseLine(releaseLine);
    const load = async () => {
      const result = await client.fetchComponentEndpoints(entity, releaseLine);
      // A release line without Endpoints of its own starts from the main
      // line's, as drafts the user reviews and saves. Without drafts the page
      // works as before, so a failure to fetch them is not an error.
      const lineDrafts =
        line && result.endpoints.length === 0
          ? await client
              .fetchReleaseLineEndpointDrafts(entity, line)
              .catch(() => [])
          : [];
      return { result, lineDrafts };
    };
    load()
      .then(({ result, lineDrafts }) => {
        if (cancelled) return;
        setAllowedEndpoints(result.allowedEndpoints ?? EMPTY);
        const allowed = result.allowedEndpoints ?? EMPTY;
        if (result.legacyEndpoints) setMode('legacy');
        else setMode(allowed.length > 0 ? 'endpoints' : 'none');
        setOriginals(result.endpoints);
        setDrafts(lineDrafts);
        const initial: EndpointExposures = {};
        for (const [name, original] of primaryOriginals(result.endpoints, {})) {
          initial[name] = {
            type: endpointTypeKey({
              kind: original.typeKind,
              name: original.typeName,
            }),
            parameters: original.parameters,
          };
        }
        for (const draft of lineDrafts) {
          if (initial[draft.workloadEndpoint]) continue;
          initial[draft.workloadEndpoint] = {
            type: endpointTypeKey({
              kind: draft.typeKind,
              name: draft.typeName,
            }),
            parameters: draft.parameters ?? {},
          };
        }
        setChoices(initial);
        const shared: Record<string, SecondaryEndpointEdit> = {};
        for (const list of secondaryOriginals(result.endpoints, {}).values()) {
          for (const original of list) {
            shared[original.name] = {
              visibility: [...original.visibility],
              parameters: original.parameters ?? {},
            };
          }
        }
        setSecondaries(shared);
        setDeleted([]);
        setLoadError(null);
      })
      .catch(e => {
        if (!cancelled) setLoadError(getErrorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, entity, releaseLine, options.skip]);

  const setChoice = useCallback(
    (workloadEndpoint: string, choice: EndpointExposureChoice) => {
      setChoices(prev => ({ ...prev, [workloadEndpoint]: choice }));
    },
    [],
  );

  const restoreChoice = useCallback(
    (workloadEndpoint: string, choice: EndpointExposureChoice | undefined) => {
      setChoices(prev => {
        const { [workloadEndpoint]: _current, ...rest } = prev;
        return choice ? { ...rest, [workloadEndpoint]: choice } : rest;
      });
    },
    [],
  );

  const renameWorkloadEndpoint = useCallback(
    (from: string, to: string) => {
      if (from === to) return;
      setRenames(prev => {
        const next = { ...prev };
        for (const original of originals) {
          if (currentEndpointName(original, prev) === from) {
            next[original.workloadEndpoint] = to;
          }
        }
        return next;
      });
      setChoices(prev => {
        if (!(from in prev)) return prev;
        const { [from]: moved, ...rest } = prev;
        return { ...rest, [to]: moved };
      });
    },
    [originals],
  );

  const setSecondary = useCallback(
    (endpointName: string, edit: SecondaryEndpointEdit) => {
      setSecondaries(prev => ({ ...prev, [endpointName]: edit }));
    },
    [],
  );

  const deleteEndpoint = useCallback((endpointName: string) => {
    setDeleted(prev =>
      prev.includes(endpointName) ? prev : [...prev, endpointName],
    );
  }, []);

  const removeCard = useCallback(
    (workloadEndpoint: string): string[] | undefined => {
      const first = primaryOriginals(originals, renames, deleted).get(
        workloadEndpoint,
      );
      const next = secondaryOriginals(originals, renames, deleted).get(
        workloadEndpoint,
      )?.[0];
      if (!first || !next) return undefined;
      const edit = secondaries[next.name] ?? {
        visibility: next.visibility,
        parameters: next.parameters ?? {},
      };
      setDeleted(prev => [...prev, first.name]);
      setSecondaries(prev => {
        const { [next.name]: _promoted, ...rest } = prev;
        return rest;
      });
      setChoices(prev => ({
        ...prev,
        [workloadEndpoint]: {
          type: endpointTypeKey({ kind: next.typeKind, name: next.typeName }),
          parameters: edit.parameters,
        },
      }));
      return [...edit.visibility];
    },
    [originals, renames, deleted, secondaries],
  );

  const prepare = useCallback(
    <T extends ExposableEndpoint>(endpoints: Record<string, T>) => {
      if (mode !== 'endpoints') return endpoints;
      const primary = primaryOriginals(originals, {});
      // A line without Endpoints of its own starts from the main line's drafts.
      const drafted = new Map<string, ComponentEndpointInput>();
      if (originals.length === 0) {
        for (const draft of drafts) {
          if (!drafted.has(draft.workloadEndpoint)) {
            drafted.set(draft.workloadEndpoint, draft);
          }
        }
      }
      const result: Record<string, T> = {};
      const deprecated: Record<string, ExposableEndpoint> = {};
      for (const [name, endpoint] of Object.entries(endpoints)) {
        const visibilitySource =
          primary.get(name)?.visibility ?? drafted.get(name)?.visibility;
        if (!visibilitySource) {
          if (exposableVisibilities(endpoint).length > 0) {
            deprecated[name] = endpoint;
          }
          result[name] = endpoint;
          continue;
        }
        // The Endpoint carries the row's visibility, project included, so the
        // row shows exactly the Endpoint's.
        result[name] = { ...endpoint, visibility: [...visibilitySource] };
      }
      setDeprecatedRows(deprecated);
      setRetired(
        originals
          .filter(original => !endpoints[original.workloadEndpoint])
          .map(original => original.name),
      );
      return result;
    },
    [mode, originals, drafts],
  );

  const apply = useCallback(
    async (
      endpoints: Record<string, ExposableEndpoint>,
      autoDeploy: boolean,
      firstEnvironment?: string,
    ) => {
      const changes = planEndpointChanges({
        mode,
        endpoints,
        allowedEndpoints,
        choices,
        originals,
        renames,
        retired,
        secondaries,
        deleted,
      });
      for (const change of changes) {
        const label =
          change.op === 'create'
            ? `for ${change.workloadEndpoint}`
            : change.original.name;
        try {
          if (change.op === 'retire') {
            await client.retireComponentEndpoint(
              entity,
              change.original.name,
              autoDeploy ? firstEnvironment : undefined,
              releaseLine,
            );
            const name = change.original.name;
            setOriginals(prev =>
              prev.map(o =>
                o === change.original ? { ...o, autoDeploy: false } : o,
              ),
            );
            setRetired(prev => [...prev, name]);
          } else if (change.op === 'delete') {
            await client.deleteComponentEndpoint(
              entity,
              change.original.name,
              releaseLine,
            );
            const name = change.original.name;
            setOriginals(prev => prev.filter(o => o !== change.original));
            setDeleted(prev => prev.filter(d => d !== name));
            setSecondaries(prev => {
              const { [name]: _gone, ...rest } = prev;
              return rest;
            });
          } else if (change.op === 'update') {
            const saved = await client.updateComponentEndpoint(
              entity,
              change.original.name,
              {
                visibility: change.visibility,
                parameters: change.parameters,
                workloadEndpoint: change.workloadEndpoint,
                ...(change.reactivate && { autoDeploy }),
              },
              releaseLine,
            );
            setOriginals(prev =>
              prev.map(o => (o === change.original ? saved : o)),
            );
            if (change.reactivate) {
              const name = change.original.name;
              setRetired(prev => prev.filter(r => r !== name));
            }
          } else {
            const { kind, name: typeName } = parseEndpointTypeKey(
              change.typeKey,
            );
            const { name } = await client.createComponentEndpoint(
              entity,
              {
                workloadEndpoint: change.workloadEndpoint,
                typeKind: kind,
                typeName,
                visibility: change.visibility,
                parameters: change.parameters,
                autoDeploy,
              },
              releaseLine,
            );
            setOriginals(prev => [
              ...prev,
              {
                name,
                releaseLine: toStoredReleaseLine(releaseLine) ?? '',
                workloadEndpoint: change.workloadEndpoint,
                typeKind: kind,
                typeName,
                visibility: change.visibility,
                parameters: change.parameters,
                autoDeploy,
              },
            ]);
          }
        } catch (e) {
          throw new Error(
            `Endpoint ${label} could not be ${
              {
                create: 'created',
                update: 'updated',
                delete: 'deleted',
                retire: 'removed',
              }[change.op]
            }: ${getErrorMessage(e)}`,
          );
        }
      }
      setRenames({});
    },
    [
      client,
      entity,
      releaseLine,
      mode,
      allowedEndpoints,
      choices,
      originals,
      renames,
      retired,
      secondaries,
      deleted,
    ],
  );

  const storedLine = toStoredReleaseLine(releaseLine);
  return useMemo(
    () => ({
      releaseLine: storedLine,
      loading,
      loadError,
      allowedEndpoints,
      originals,
      draftedFromMain: originals.length === 0 ? drafts.length : 0,
      choices,
      renames,
      mode,
      deprecatedRows,
      retired,
      secondaries,
      deleted,
      setSecondary,
      deleteEndpoint,
      removeCard,
      setChoice,
      restoreChoice,
      renameWorkloadEndpoint,
      prepare,
      apply,
    }),
    [
      storedLine,
      loading,
      loadError,
      allowedEndpoints,
      originals,
      drafts,
      choices,
      renames,
      mode,
      deprecatedRows,
      retired,
      secondaries,
      deleted,
      setSecondary,
      deleteEndpoint,
      removeCard,
      setChoice,
      restoreChoice,
      renameWorkloadEndpoint,
      prepare,
      apply,
    ],
  );
}
