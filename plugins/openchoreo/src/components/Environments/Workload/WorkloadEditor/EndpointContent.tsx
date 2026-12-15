import { FC, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Typography } from '@material-ui/core';
import { Alert } from '@material-ui/lab';
import { useEntity } from '@backstage/plugin-catalog-react';
import {
  CHOREO_ANNOTATIONS,
  NO_ENDPOINT,
  endpointProtocol,
  endpointTypeOptions,
  endpointTypeProtocols,
  protocolForEndpointType,
  endpointVisibilities,
  type AllowedEndpointTypeEntry,
  type ComponentEndpointSummary,
  type EndpointExposureChoice,
  WorkloadEndpoint,
} from '@openchoreo/backstage-plugin-common';
import {
  EndpointList,
  endpointProtocolChanges,
  useEndpointEditBuffer,
} from '@openchoreo/backstage-plugin-react';
import { useWorkloadContext } from '../WorkloadContext';
import type { ComponentEndpointsState } from '../hooks/useComponentEndpoints';
import {
  endpointCards,
  endpointOriginalTypeKey,
  primaryOriginals,
  secondaryOriginals,
} from '../componentEndpointDrafts';
import {
  chosenEndpointTypeKeys,
  useEndpointTypeSchemas,
} from './EndpointExposure';
import {
  EndpointTypePicker,
  useEndpointTypeDetails,
} from './EndpointTypePicker';
import {
  ComponentEndpointExposure,
  ComponentEndpointTypeHeader,
  cardEndpointType,
} from './ComponentEndpointExposure';
import { SharedEndpointCard } from './SharedEndpointCard';

const NO_KEYS: string[] = [];

interface EndpointContentProps {
  endpoints: { [key: string]: WorkloadEndpoint };
  onEndpointReplace: (
    endpointName: string,
    endpoint: WorkloadEndpoint,
    oldNameToRemove?: string,
  ) => void;
  onAddEndpoint: () => string;
  onRemoveEndpoint: (endpointName: string) => void;
  disabled: boolean;
  /**
   * The component's own Endpoints and the form the tab shows, which its
   * ComponentType decides (see EndpointFormMode). Without it the tab shows
   * the legacy form.
   */
  componentEndpoints?: ComponentEndpointsState;
}

/** The Endpoint a workload endpoint's own card shows, by name. */
function primaryOriginalName(
  state: ComponentEndpointsState,
  workloadEndpoint: string,
): string | undefined {
  return primaryOriginals(state.originals, state.renames).get(workloadEndpoint)
    ?.name;
}

/** The protocols every given Endpoint type carries. */
function sharedProtocols(
  typeKeys: string[],
  allowedEndpoints: AllowedEndpointTypeEntry[],
): string[] {
  const [first, ...rest] = typeKeys;
  if (!first) return [];
  return endpointTypeProtocols(first, allowedEndpoints).filter(protocol =>
    rest.every(key =>
      endpointTypeProtocols(key, allowedEndpoints).includes(protocol),
    ),
  );
}

/**
 * The protocols an exposed card offers: those all its Endpoint types carry.
 * When they carry none in common, as when one of the types is no longer
 * allowed, only the protocol it has now is offered, rather than every
 * protocol, so it can't be switched to one its Endpoints can't route.
 */
function protocolChoices(
  shared: string[],
  current: string | undefined,
): string[] | undefined {
  if (shared.length > 0) return shared;
  return current ? [current] : undefined;
}

export const EndpointContent: FC<EndpointContentProps> = ({
  endpoints,
  onEndpointReplace,
  onAddEndpoint,
  onRemoveEndpoint,
  disabled: disabledProp,
  componentEndpoints,
}) => {
  // Until the ComponentType has been read, the tab doesn't know its form, so
  // its rows can't be edited.
  const disabled = disabledProp || !!componentEndpoints?.loadError;
  const { setEditingSection } = useWorkloadContext();
  const { entity } = useEntity();

  // A renamed workload endpoint keeps its Endpoints.
  const renameWorkloadEndpoint = componentEndpoints?.renameWorkloadEndpoint;
  const handleEndpointReplace = useCallback(
    (
      endpointName: string,
      endpoint: WorkloadEndpoint,
      oldNameToRemove?: string,
    ) => {
      if (oldNameToRemove && oldNameToRemove !== endpointName) {
        renameWorkloadEndpoint?.(oldNameToRemove, endpointName);
      }
      onEndpointReplace(endpointName, endpoint, oldNameToRemove);
    },
    [onEndpointReplace, renameWorkloadEndpoint],
  );

  const editBuffer = useEndpointEditBuffer({
    endpoints,
    onEndpointReplace: handleEndpointReplace,
    onRemoveEndpoint,
  });

  // A workload endpoint is identified by its name, so a card can't take a
  // name another workload endpoint already has: applying it would replace
  // that one. Ports are free; two names can share one.
  const editingRowName = editBuffer.editingRow?.endpointName;
  const bufferedName = editBuffer.editBufferName;
  const nameError =
    editingRowName &&
    bufferedName &&
    bufferedName !== editingRowName &&
    Object.prototype.hasOwnProperty.call(endpoints, bufferedName)
      ? `There's already an endpoint named ${bufferedName}.`
      : undefined;
  const checkedEditBuffer = useMemo(
    () => (nameError ? { ...editBuffer, isBufferValid: false } : editBuffer),
    [editBuffer, nameError],
  );

  // The card of a further Endpoint on a workload endpoint being edited, by
  // Endpoint name. Only one card is edited at a time, of either kind.
  const [sharedEditing, setSharedEditing] = useState<string | null>(null);
  const anyCardEditing = editBuffer.isAnyRowEditing || !!sharedEditing;

  // Report editing state to context
  useEffect(() => {
    setEditingSection('endpoints', anyCardEditing);
  }, [anyCardEditing, setEditingSection]);
  // Switching to another tab unmounts this one, and its draft with it: stop
  // reporting it as being edited, or saving would stay disabled.
  useEffect(
    () => () => setEditingSection('endpoints', false),
    [setEditingSection],
  );

  const endpointsForm =
    componentEndpoints?.mode === 'endpoints' ? componentEndpoints : undefined;

  // The further Endpoints on each workload endpoint, after the one its own
  // card shows: each is a card of its own under that one.
  const secondaries = useMemo(
    () =>
      endpointsForm
        ? secondaryOriginals(endpointsForm.originals, endpointsForm.renames)
        : new Map<string, ComponentEndpointSummary[]>(),
    [endpointsForm],
  );

  // A row's type and parameters are edited with the row, so cancelling the
  // edit puts back the choice the row had when editing started.
  const editStart = useRef<{
    name: string;
    choice: EndpointExposureChoice | undefined;
  } | null>(null);
  const formChoices = endpointsForm?.choices;
  const restoreChoice = endpointsForm?.restoreChoice;
  // A card with an Endpoint type needs a visibility, project included, for
  // its Endpoint to carry, so it can't be applied without one.
  const editingName = editBuffer.editingRow?.endpointName;
  const missingVisibility =
    !!endpointsForm &&
    !!editingName &&
    !!editBuffer.editBuffer &&
    cardEndpointType(editBuffer.editBuffer, endpointsForm, editingName) !==
      NO_ENDPOINT &&
    endpointVisibilities(editBuffer.editBuffer).length === 0;
  const listEditBuffer = useMemo(
    () =>
      formChoices && restoreChoice
        ? {
            ...checkedEditBuffer,
            isAnyRowEditing: anyCardEditing,
            isBufferValid:
              checkedEditBuffer.isBufferValid && !missingVisibility,
            startEdit: (name: string) => {
              editStart.current = { name, choice: formChoices[name] };
              editBuffer.startEdit(name);
            },
            // A new card has no choice to go back to.
            startNew: (name: string, initial?: WorkloadEndpoint) => {
              editStart.current = { name, choice: undefined };
              editBuffer.startNew(name, initial);
            },
            applyEdit: () => {
              editStart.current = null;
              editBuffer.applyEdit();
            },
            cancelEdit: () => {
              const start = editStart.current;
              editStart.current = null;
              if (start) restoreChoice(start.name, start.choice);
              editBuffer.cancelEdit();
            },
          }
        : checkedEditBuffer,
    [
      editBuffer,
      checkedEditBuffer,
      formChoices,
      restoreChoice,
      missingVisibility,
      anyCardEditing,
    ],
  );
  const choices = endpointsForm?.choices;
  const allowedEndpoints = endpointsForm?.allowedEndpoints;
  const typeOptionKeys = useMemo(
    () => endpointTypeOptions(allowedEndpoints ?? []).map(o => o.key),
    [allowedEndpoints],
  );
  const typeKeys = useMemo(() => {
    if (!allowedEndpoints || !choices) return NO_KEYS;
    const keys = chosenEndpointTypeKeys(endpoints, allowedEndpoints, choices);
    const shared = [...secondaries.values()]
      .flat()
      .map(endpointOriginalTypeKey);
    return shared.length > 0 ? [...new Set([...keys, ...shared])] : keys;
  }, [endpoints, allowedEndpoints, choices, secondaries]);
  const schemas = useEndpointTypeSchemas(
    typeKeys,
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE] ?? '',
  );

  // The catalog's title and description of each allowed type, for the type
  // picker and each card's heading.
  const typeDetails = useEndpointTypeDetails(
    typeOptionKeys,
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE] ?? '',
    !!endpointsForm,
  );
  // In the Endpoints form a card's Endpoint type decides the protocols it
  // can take; only a card with a type takes visibility beyond project, and
  // its Endpoint carries every visibility, project included.
  const rowEditorProps = useCallback(
    (savedName: string, endpoint: WorkloadEndpoint, isEditing: boolean) => {
      if (!endpointsForm) return undefined;
      const typeKey = cardEndpointType(endpoint, endpointsForm, savedName);
      const exposed = typeKey !== NO_ENDPOINT;
      // Every Endpoint on the workload endpoint has to carry its protocol,
      // so it can only take a protocol all of their types support.
      const protocols = exposed
        ? sharedProtocols(
            [
              typeKey,
              ...(secondaries.get(savedName) ?? []).map(
                endpointOriginalTypeKey,
              ),
            ],
            endpointsForm.allowedEndpoints,
          )
        : [];
      return {
        header:
          isEditing && exposed ? (
            <ComponentEndpointTypeHeader
              workloadEndpoint={savedName}
              endpoint={endpoint}
              state={endpointsForm}
              details={typeDetails}
            />
          ) : undefined,
        protocolOptions: exposed
          ? protocolChoices(protocols, endpointProtocol(endpoint))
          : undefined,
        visibilityDisabledReason: exposed
          ? undefined
          : 'This endpoint has no Endpoint type, so it stays within the project. To expose an endpoint beyond it, add one with an Endpoint type.',
        // The Endpoint carries every visibility, project included.
        projectVisibilitySelectable: exposed,
        // The type's parameters sit beside the endpoint's own fields.
        detailsBeside: exposed,
        visibilityError:
          exposed && endpointVisibilities(endpoint).length === 0
            ? 'Select at least one visibility.'
            : undefined,
        nameError: isEditing ? nameError : undefined,
      };
    },
    [endpointsForm, typeDetails, nameError, secondaries],
  );

  const setChoice = endpointsForm?.setChoice;

  // Adding an endpoint in the Endpoints form takes two steps: pick how it's
  // exposed, then fill in its card, which opens with that type and one of
  // the type's protocols.
  const [pickerOpen, setPickerOpen] = useState(false);
  const startNew = listEditBuffer.startNew;
  const handlePickType = useCallback(
    (typeKey: string) => {
      setPickerOpen(false);
      if (!allowedEndpoints || !setChoice) return;
      const name = onAddEndpoint();
      setChoice(name, { type: typeKey });
      const protocol = protocolForEndpointType(
        'HTTP',
        typeKey,
        allowedEndpoints,
      );
      const base: WorkloadEndpoint = {
        type: 'HTTP',
        port: 8080,
        visibility: ['project'],
      };
      const initial = Object.fromEntries([
        ...Object.entries(base),
        ...endpointProtocolChanges(base, protocol),
      ]) as WorkloadEndpoint;
      startNew(name, initial);
    },
    [allowedEndpoints, setChoice, onAddEndpoint, startNew],
  );

  const renderSharedCards = useCallback(
    (savedName: string) => {
      const shared = secondaries.get(savedName);
      const row = endpoints[savedName];
      if (!endpointsForm || !shared || !row) return null;
      const protocols = sharedProtocols(
        [
          cardEndpointType(row, endpointsForm, savedName),
          ...shared.map(endpointOriginalTypeKey),
        ].filter(key => key !== NO_ENDPOINT),
        endpointsForm.allowedEndpoints,
      );
      const firstName = primaryOriginalName(endpointsForm, savedName);
      return shared.map(original => (
        <SharedEndpointCard
          key={original.name}
          original={original}
          firstEndpoint={firstName}
          workloadEndpoint={savedName}
          row={row}
          edit={
            endpointsForm.secondaries[original.name] ?? {
              visibility: original.visibility,
              parameters: original.parameters ?? {},
            }
          }
          allowedEndpoints={endpointsForm.allowedEndpoints}
          schemas={schemas}
          details={typeDetails}
          protocolOptions={protocolChoices(protocols, endpointProtocol(row))}
          isNameTaken={name =>
            Object.prototype.hasOwnProperty.call(endpoints, name)
          }
          disabled={disabled}
          locked={anyCardEditing}
          editing={sharedEditing === original.name}
          onStartEdit={() => setSharedEditing(original.name)}
          onEndEdit={() => setSharedEditing(null)}
          onApply={change => {
            endpointsForm.setSecondary(original.name, change.edit);
            const renamed = change.name !== savedName;
            if (renamed || JSON.stringify(change.row) !== JSON.stringify(row)) {
              handleEndpointReplace(
                change.name,
                change.row,
                renamed ? savedName : undefined,
              );
            }
          }}
        />
      ));
    },
    [
      secondaries,
      endpoints,
      endpointsForm,
      schemas,
      typeDetails,
      disabled,
      anyCardEditing,
      sharedEditing,
      handleEndpointReplace,
    ],
  );

  const deprecatedRows = endpointsForm?.deprecatedRows;
  const cards = useMemo(
    () =>
      endpointCards(endpoints, endpointsForm?.mode, deprecatedRows, choices),
    [endpoints, endpointsForm?.mode, deprecatedRows, choices],
  );

  if (componentEndpoints?.mode === 'none' && !componentEndpoints.loadError) {
    return (
      <Typography variant="body2" color="textSecondary">
        This component type doesn't allow Endpoints, so its endpoints can't be
        configured here.
      </Typography>
    );
  }

  return (
    <>
      {componentEndpoints?.loadError && (
        <Typography variant="body2" color="error" gutterBottom>
          Could not load the component's Endpoints:{' '}
          {componentEndpoints.loadError}
        </Typography>
      )}
      {componentEndpoints?.mode === 'endpoints' &&
        componentEndpoints.draftedFromMain > 0 && (
          <Box mb={2}>
            <Alert severity="info">
              This release line has no Endpoints yet, so the endpoints are
              prefilled from the main line's Endpoints. Review each one's
              Endpoint type and parameters, such as its path, before saving:
              saving creates these Endpoints for this release line.
            </Alert>
          </Box>
        )}
      {endpointsForm ? (
        <EndpointList
          endpoints={cards}
          disabled={disabled}
          editBuffer={listEditBuffer}
          onRemoveEndpoint={onRemoveEndpoint}
          onAddEndpoint={onAddEndpoint}
          onAddRequest={() => setPickerOpen(true)}
          hideAddButton={pickerOpen}
          rowEditorProps={rowEditorProps}
          renderAfterRow={renderSharedCards}
          renderDetails={(_name, endpoint, savedName, isEditing) => (
            <ComponentEndpointExposure
              workloadEndpoint={savedName}
              endpoint={endpoint}
              state={endpointsForm}
              schemas={schemas}
              disabled={disabled}
              editing={isEditing}
              details={typeDetails}
            />
          )}
        />
      ) : (
        <EndpointList
          endpoints={endpoints}
          disabled={disabled}
          editBuffer={checkedEditBuffer}
          onRemoveEndpoint={onRemoveEndpoint}
          onAddEndpoint={onAddEndpoint}
          rowEditorProps={(_name, _endpoint, isEditing) =>
            isEditing && nameError ? { nameError } : undefined
          }
        />
      )}
      {endpointsForm && (
        <EndpointTypePicker
          open={pickerOpen}
          allowedEndpoints={endpointsForm.allowedEndpoints}
          details={typeDetails}
          onSelect={handlePickType}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  );
};
