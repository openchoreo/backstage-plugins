import type { FC, ReactNode } from 'react';
import { Box, Button } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import AddIcon from '@material-ui/icons/Add';
import type { WorkloadEndpoint } from '@openchoreo/backstage-plugin-common';
import { EndpointEditor, type EndpointEditorProps } from '../EndpointEditor';
import type { UseEndpointEditBufferResult } from '../../hooks/useEndpointEditBuffer';

const useStyles = makeStyles(theme => ({
  rowWrapper: {
    marginBottom: theme.spacing(1),
  },
  addButton: {
    marginTop: theme.spacing(1),
  },
}));

export interface EndpointListProps {
  /** Endpoints to display */
  endpoints: { [key: string]: WorkloadEndpoint };
  /** Whether editing is disabled */
  disabled: boolean;
  /** Edit buffer state and handlers from useEndpointEditBuffer */
  editBuffer: UseEndpointEditBufferResult;
  /** Callback when endpoint should be removed */
  onRemoveEndpoint: (endpointName: string) => void;
  /** Callback to add new endpoint (returns the new endpoint name) */
  onAddEndpoint: () => string;
  /**
   * Replaces what the Add button does, e.g. to ask how the endpoint is
   * exposed first. The caller then adds the row and starts editing it.
   */
  onAddRequest?: () => void;
  /** Leaves the Add button out, e.g. while something else takes its place. */
  hideAddButton?: boolean;
  /**
   * Extra content shown inside an endpoint's row (for example how it is
   * exposed). For the row being edited it receives the edited name and
   * values, so it follows the form as the developer types, and as
   * `savedName` the name the row is saved under. `isEditing` tells whether
   * the row is open for editing, so details can be read-only otherwise.
   */
  renderDetails?: (
    endpointName: string,
    endpoint: WorkloadEndpoint,
    savedName: string,
    isEditing: boolean,
  ) => ReactNode;
  /**
   * Further editor settings for a row, such as a header above its fields,
   * the protocols it can take and what its visibility field says. Receives
   * the row's saved name and its values (the edited ones while editing), so
   * the settings follow the form as the developer types.
   */
  rowEditorProps?: (
    savedName: string,
    endpoint: WorkloadEndpoint,
    isEditing: boolean,
  ) => RowEditorProps | undefined;
  /**
   * Content placed right after a row, such as further cards for the same
   * workload endpoint. Receives the row's saved name.
   */
  renderAfterRow?: (savedName: string) => ReactNode;
}

/** The editor settings a list can set per row. */
export type RowEditorProps = Pick<
  EndpointEditorProps,
  | 'header'
  | 'protocolOptions'
  | 'projectVisibilitySelectable'
  | 'detailsBeside'
  | 'visibilityDisabledReason'
  | 'visibilityError'
  | 'nameError'
>;

/**
 * Endpoint list with inline editing support.
 * Only one endpoint can be edited at a time.
 */
export const EndpointList: FC<EndpointListProps> = ({
  endpoints,
  disabled,
  editBuffer,
  onRemoveEndpoint,
  onAddEndpoint,
  renderDetails,
  rowEditorProps,
  renderAfterRow,
  onAddRequest,
  hideAddButton,
}) => {
  const classes = useStyles();

  const handleAddEndpoint = () => {
    if (onAddRequest) {
      onAddRequest();
      return;
    }
    const newEndpointName = onAddEndpoint();
    editBuffer.startNew(newEndpointName);
  };

  const handleRemoveEndpoint = (endpointName: string) => {
    // If deleting the row being edited, clear edit state first
    if (editBuffer.isRowEditing(endpointName)) {
      editBuffer.clearEditState();
    }
    onRemoveEndpoint(endpointName);
  };

  const endpointEntries = Object.entries(endpoints);

  return (
    <Box>
      {endpointEntries.map(([endpointName, endpoint]) => {
        const isCurrentlyEditing = editBuffer.isRowEditing(endpointName);
        const shown =
          isCurrentlyEditing && editBuffer.editBuffer
            ? editBuffer.editBuffer
            : endpoint;

        return (
          <Box key={endpointName} className={classes.rowWrapper}>
            <EndpointEditor
              endpointName={
                isCurrentlyEditing && editBuffer.editBufferName !== null
                  ? editBuffer.editBufferName
                  : endpointName
              }
              {...rowEditorProps?.(endpointName, shown, isCurrentlyEditing)}
              endpoint={shown}
              disabled={disabled}
              isEditing={isCurrentlyEditing}
              onEdit={() => editBuffer.startEdit(endpointName)}
              onApply={editBuffer.applyEdit}
              onCancel={editBuffer.cancelEdit}
              editDisabled={editBuffer.isAnyRowEditing && !isCurrentlyEditing}
              deleteDisabled={editBuffer.isAnyRowEditing && !isCurrentlyEditing}
              applyDisabled={isCurrentlyEditing && !editBuffer.isBufferValid}
              onChange={editBuffer.updateBuffer}
              onNameChange={editBuffer.updateBufferName}
              onRemove={() => handleRemoveEndpoint(endpointName)}
              details={
                isCurrentlyEditing
                  ? renderDetails?.(
                      editBuffer.editBufferName ?? endpointName,
                      editBuffer.editBuffer ?? endpoint,
                      endpointName,
                      true,
                    )
                  : renderDetails?.(endpointName, endpoint, endpointName, false)
              }
            />
            {renderAfterRow?.(endpointName)}
          </Box>
        );
      })}
      {!hideAddButton && (
        <Button
          startIcon={<AddIcon />}
          onClick={handleAddEndpoint}
          variant="outlined"
          size="small"
          className={classes.addButton}
          disabled={disabled || editBuffer.isAnyRowEditing}
          color="primary"
        >
          Add Endpoint
        </Button>
      )}
    </Box>
  );
};
