import { useState } from 'react';
import { Box, Typography } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import type {
  AllowedEndpointTypeEntry,
  ComponentEndpointSummary,
  WorkloadEndpoint,
} from '@openchoreo/backstage-plugin-common';
import { EndpointEditor } from '@openchoreo/backstage-plugin-react';
import {
  fallbackTypeDescription,
  type EndpointTypeDetails,
} from './EndpointTypePicker';
import {
  EndpointTypeParameters,
  endpointTypeLabel,
  type SchemaState,
} from './EndpointExposure';
import { parameterSummary, readiness } from './ComponentEndpointExposure';
import {
  endpointOriginalTypeKey,
  type SecondaryEndpointEdit,
} from '../componentEndpointDrafts';

const useStyles = makeStyles(theme => ({
  card: {
    marginTop: theme.spacing(1),
  },
  typeLabel: {
    fontSize: '0.75rem',
    fontWeight: 500,
    color: theme.palette.text.secondary,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  },
  typeTitle: {
    fontSize: '0.95rem',
    fontWeight: 600,
    marginTop: theme.spacing(0.25),
  },
  typeDescription: {
    fontSize: '0.8125rem',
    color: theme.palette.text.secondary,
    marginTop: theme.spacing(0.25),
  },
  summary: {
    fontSize: '0.8125rem',
    color: theme.palette.text.secondary,
  },
  summaryType: {
    fontWeight: 600,
    color: theme.palette.text.primary,
  },
}));

/** What applying a shared card's edit changes. */
export interface SharedEndpointCardChange {
  /** The workload endpoint's name after the edit; a rename if it differs. */
  name: string;
  /** The workload endpoint's fields after the edit, shared by every card on it. */
  row: WorkloadEndpoint;
  /** The Endpoint's own visibility and parameters. */
  edit: SecondaryEndpointEdit;
}

export interface SharedEndpointCardProps {
  /** The Endpoint this card shows. */
  original: ComponentEndpointSummary;
  /** The workload endpoint's name as saved on the page. */
  workloadEndpoint: string;
  /** The workload endpoint's values, shared with the other cards on it. */
  row: WorkloadEndpoint;
  /** The Endpoint's visibility and parameters as edited on the page. */
  edit: SecondaryEndpointEdit;
  allowedEndpoints: AllowedEndpointTypeEntry[];
  schemas: Record<string, SchemaState>;
  details: Record<string, EndpointTypeDetails>;
  /** The protocols the workload endpoint can take: those every card's type carries. */
  protocolOptions?: readonly string[];
  /** Whether another workload endpoint already has this name. */
  isNameTaken: (name: string) => boolean;
  disabled: boolean;
  /** Another card is being edited. */
  locked: boolean;
  editing: boolean;
  onStartEdit: () => void;
  onEndEdit: () => void;
  onApply: (change: SharedEndpointCardChange) => void;
  onDelete: () => void;
}

/**
 * The card of an Endpoint that shares its workload endpoint with another:
 * several Endpoints can expose one workload endpoint, and each gets a card.
 * The workload endpoint's fields (name, port, protocol, schema) are the
 * row's, so changing them here changes every card on it, and a rename moves
 * every Endpoint along on save. The visibility and parameters are this
 * Endpoint's own, and its type is fixed.
 */
export const SharedEndpointCard = ({
  original,
  workloadEndpoint,
  row,
  edit,
  allowedEndpoints,
  schemas,
  details,
  protocolOptions,
  isNameTaken,
  disabled,
  locked,
  editing,
  onStartEdit,
  onEndEdit,
  onApply,
  onDelete,
}: SharedEndpointCardProps) => {
  const classes = useStyles();
  const typeKey = endpointOriginalTypeKey(original);
  const [draft, setDraft] = useState<SharedEndpointCardChange | null>(null);

  const shownName = editing && draft ? draft.name : workloadEndpoint;
  const shownRow = editing && draft ? draft.row : row;
  const shownEdit = editing && draft ? draft.edit : edit;

  const nameError =
    editing &&
    draft &&
    draft.name !== workloadEndpoint &&
    isNameTaken(draft.name)
      ? `There's already an endpoint named ${draft.name}.`
      : undefined;
  const visibilityError =
    shownEdit.visibility.length === 0
      ? 'Select at least one visibility.'
      : undefined;
  const valid =
    !!draft &&
    draft.name.trim() !== '' &&
    !!draft.row.port &&
    !nameError &&
    !visibilityError;

  const info = details[typeKey];
  const header = (
    <Box>
      <Typography className={classes.typeLabel}>Endpoint type</Typography>
      <Typography className={classes.typeTitle}>
        {info?.title || endpointTypeLabel(typeKey, allowedEndpoints)}
      </Typography>
      <Typography className={classes.typeDescription}>
        {info?.description || fallbackTypeDescription(typeKey)}
      </Typography>
    </Box>
  );

  const parameters = parameterSummary(shownEdit.parameters);
  const summary = (
    <Typography className={classes.summary}>
      <span className={classes.summaryType}>
        {info?.title || endpointTypeLabel(typeKey, allowedEndpoints)}
      </span>
      {` · Endpoint ${original.name} · ${readiness(original)}`}
      {parameters && ` · ${parameters}`}
    </Typography>
  );

  return (
    <Box className={classes.card}>
      <EndpointEditor
        endpointName={shownName}
        endpoint={{ ...shownRow, visibility: shownEdit.visibility } as any}
        disabled={disabled}
        isEditing={editing}
        onEdit={() => {
          setDraft({ name: workloadEndpoint, row, edit });
          onStartEdit();
        }}
        onApply={() => {
          if (!draft || !valid) return;
          onApply(draft);
          setDraft(null);
          onEndEdit();
        }}
        onCancel={() => {
          setDraft(null);
          onEndEdit();
        }}
        editDisabled={locked && !editing}
        deleteDisabled={locked && !editing}
        applyDisabled={editing && !valid}
        onChange={(field, value) =>
          setDraft(prev => {
            if (!prev) return prev;
            if (field === 'visibility') {
              return { ...prev, edit: { ...prev.edit, visibility: value } };
            }
            return { ...prev, row: { ...prev.row, [field]: value } };
          })
        }
        onNameChange={name =>
          setDraft(prev => (prev ? { ...prev, name } : prev))
        }
        onRemove={onDelete}
        header={editing ? header : undefined}
        protocolOptions={protocolOptions}
        projectVisibilitySelectable
        detailsBeside={editing}
        visibilityError={visibilityError}
        nameError={nameError}
        details={
          editing && draft ? (
            <EndpointTypeParameters
              typeKey={typeKey}
              parameters={draft.edit.parameters}
              schemas={schemas}
              onChange={next =>
                setDraft(prev =>
                  prev
                    ? { ...prev, edit: { ...prev.edit, parameters: next } }
                    : prev,
                )
              }
              disabled={disabled}
            />
          ) : (
            summary
          )
        }
      />
    </Box>
  );
};
