import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@material-ui/core';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { YamlViewer } from '@openchoreo/backstage-design-system';
import { YamlDiffViewer } from '@openchoreo/backstage-plugin-react';
import YAML from 'yaml';
import { openChoreoClientApiRef } from '../../../api/OpenChoreoClientApi';
import {
  endpointOwnFields,
  endpointTypeLabel,
  endpointTypeTemplateChanged,
  type EndpointReleaseChange,
} from '../hooks/endpointReleaseDiff';

export interface ComponentReleaseDiffDialogProps {
  open: boolean;
  onClose: () => void;
  /** The downstream env (the one that's behind). */
  environmentName: string;
  releaseName?: string;
  /** The upstream env that's ahead. */
  upstreamEnvName: string;
  upstreamReleaseName?: string;
  /**
   * The component's own Endpoints whose release differs between the two
   * envs. Each gets its own diff of the Endpoint's fields.
   */
  endpointDiffs?: EndpointReleaseChange[];
}

type PreviewMode = 'same' | 'diff' | 'source-only' | 'target-only' | 'empty';

/**
 * One side's release manifest, fetched when the dialog opens: the release as
 * fetched (`raw`) and the part of it `shown` as YAML. Both are cleared when
 * the release changes and set only by the latest fetch, so a slow response
 * for a release no longer compared never shows.
 */
function useReleaseYaml(
  open: boolean,
  fetchRelease: (name: string) => Promise<unknown>,
  releaseName: string | undefined,
  describe: string,
  shown: (release: Record<string, unknown>) => unknown = release => release,
): {
  yaml: string | null;
  raw: Record<string, unknown> | null;
  error: string | null;
  loading: boolean;
} {
  const [yaml, setYaml] = useState<string | null>(null);
  const [raw, setRaw] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setYaml(null);
    setRaw(null);
    setError(null);
    if (!open || !releaseName) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    fetchRelease(releaseName)
      .then(value => {
        if (cancelled) return;
        if (value === undefined) {
          setError(`Couldn't fetch ${describe}.`);
          return;
        }
        const release = value as Record<string, unknown>;
        setRaw(release);
        setYaml(YAML.stringify(shown(release)));
      })
      .catch(e => {
        if (!cancelled) setError(e?.message ?? `Couldn't fetch ${describe}.`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // fetchRelease and shown are recreated per render; the release name
    // drives the fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, releaseName, describe]);

  return { yaml, raw, error, loading };
}

/**
 * The diff of one Endpoint's own fields between the release the env behind
 * runs and the one it would get, with a note when the EndpointType template
 * frozen on the releases changed too, which those fields don't show.
 */
const EndpointDiffSection = ({
  open,
  change,
  environmentName,
  upstreamEnvName,
  height,
}: {
  open: boolean;
  change: EndpointReleaseChange;
  environmentName: string;
  upstreamEnvName: string;
  height: string;
}) => {
  const api = useApi(openChoreoClientApiRef);
  const { entity } = useEntity();
  const fetchEndpointRelease = (name: string) =>
    api
      .fetchEndpointRelease(entity, name)
      .then(res => (res?.success && res.data ? res.data : undefined));
  const from = useReleaseYaml(
    open,
    fetchEndpointRelease,
    change.fromRelease,
    `${environmentName}'s release of ${change.name}`,
    endpointOwnFields,
  );
  const to = useReleaseYaml(
    open,
    fetchEndpointRelease,
    change.toRelease,
    `${upstreamEnvName}'s release of ${change.name}`,
    endpointOwnFields,
  );
  const templateChanged =
    !!from.raw && !!to.raw && endpointTypeTemplateChanged(from.raw, to.raw);
  const ownFieldsSame = !!from.yaml && from.yaml === to.yaml;

  return (
    <Box mt={3}>
      <Typography variant="subtitle2" gutterBottom>
        Endpoint {change.name}
      </Typography>
      {(from.loading || to.loading) && <CircularProgress size={20} />}
      {(from.error || to.error) && (
        <Typography variant="body2" color="error">
          {from.error ?? to.error}
        </Typography>
      )}
      {templateChanged && (
        <Typography variant="body2" color="textSecondary" gutterBottom>
          The {endpointTypeLabel(to.raw ?? undefined)} template changed between
          these releases.
        </Typography>
      )}
      {ownFieldsSame && (
        <Typography variant="body2" color="textSecondary">
          The Endpoint's own fields are the same in both releases.
        </Typography>
      )}
      {change.removed && from.yaml && (
        <>
          <Typography variant="body2" color="textSecondary" gutterBottom>
            Deleted with its workload endpoint, but still deployed in{' '}
            <strong>{environmentName}</strong>; the promotion removes it from
            there. This is the release it runs now.
          </Typography>
          <YamlViewer value={from.yaml} maxHeight={height} showLineNumbers />
        </>
      )}
      {!change.fromRelease && to.yaml && (
        <>
          <Typography variant="body2" color="textSecondary" gutterBottom>
            Not deployed in <strong>{environmentName}</strong> yet; this is what
            it gets from <strong>{upstreamEnvName}</strong>.
          </Typography>
          <YamlViewer value={to.yaml} maxHeight={height} showLineNumbers />
        </>
      )}
      {change.fromRelease && from.yaml && to.yaml && !ownFieldsSame && (
        <YamlDiffViewer
          original={from.yaml}
          modified={to.yaml}
          originalLabel={`${environmentName} (${change.fromRelease})`}
          modifiedLabel={`${upstreamEnvName} (${change.toRelease})`}
          height={height}
        />
      )}
    </Box>
  );
};

/**
 * Modal that compares what two environments run: the component's
 * `ComponentRelease` manifests side by side, and the own fields of each of
 * the component's Endpoints whose release differs. When both envs run the
 * same component release, it says so instead of showing an empty diff. When
 * only one side has a release (e.g. a first-time promotion to a brand-new
 * env), it degrades to a single-manifest preview with explanatory copy.
 */
export const ComponentReleaseDiffDialog = ({
  open,
  onClose,
  environmentName,
  releaseName,
  upstreamEnvName,
  upstreamReleaseName,
  endpointDiffs = [],
}: ComponentReleaseDiffDialogProps) => {
  const api = useApi(openChoreoClientApiRef);
  const { entity } = useEntity();

  const resolvePreviewMode = (): PreviewMode => {
    if (releaseName && upstreamReleaseName) {
      return releaseName === upstreamReleaseName ? 'same' : 'diff';
    }
    if (upstreamReleaseName) return 'source-only';
    if (releaseName) return 'target-only';
    return 'empty';
  };
  const previewMode = resolvePreviewMode();
  const fetchComponent = previewMode !== 'same' && previewMode !== 'empty';

  const fetchComponentRelease = (name: string) =>
    api
      .fetchComponentRelease(entity, name)
      .then(res => (res?.success && res.data ? res.data : undefined));

  // Diff orientation: LHS shows the target env's *current* release ("before"),
  // RHS shows the upstream env's incoming release ("after"). The dialog title's
  // `upstreamEnv → targetEnv` arrow still reflects promotion direction, not
  // LHS → RHS.
  const original = useReleaseYaml(
    open && fetchComponent,
    fetchComponentRelease,
    releaseName,
    `${environmentName}'s release manifest`,
  );
  const modified = useReleaseYaml(
    open && fetchComponent,
    fetchComponentRelease,
    upstreamReleaseName,
    `${upstreamEnvName}'s release manifest`,
  );
  const loading = original.loading || modified.loading;
  const error = original.error ?? modified.error;
  const height = endpointDiffs.length > 0 ? '40vh' : '60vh';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="lg"
      fullWidth
      aria-labelledby="component-release-diff-dialog-title"
    >
      <DialogTitle id="component-release-diff-dialog-title">
        Release diff — {upstreamEnvName} → {environmentName}
      </DialogTitle>
      <DialogContent dividers>
        {endpointDiffs.length > 0 && (
          <Typography variant="subtitle2" gutterBottom>
            Component
          </Typography>
        )}
        {previewMode === 'empty' && (
          <Typography variant="body2" color="textSecondary">
            Both environments need a release on them to compare.
          </Typography>
        )}
        {previewMode === 'same' && (
          <Typography variant="body2" color="textSecondary">
            No component changes: both environments run {releaseName}.
          </Typography>
        )}
        {loading && (
          <Box display="flex" justifyContent="center" py={3}>
            <CircularProgress size={24} />
          </Box>
        )}
        {error && (
          <Typography variant="body2" color="error">
            {error}
          </Typography>
        )}
        {previewMode === 'diff' && original.yaml && modified.yaml && (
          <YamlDiffViewer
            original={original.yaml}
            modified={modified.yaml}
            originalLabel={`${environmentName} (${releaseName})`}
            modifiedLabel={`${upstreamEnvName} (${upstreamReleaseName})`}
            height={height}
          />
        )}
        {previewMode === 'source-only' && modified.yaml && (
          <>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              <strong>{environmentName}</strong> has no release yet — this is
              the manifest that will be created from{' '}
              <strong>{upstreamEnvName}</strong>.
            </Typography>
            <YamlViewer
              value={modified.yaml}
              maxHeight={height}
              showLineNumbers
            />
          </>
        )}
        {previewMode === 'target-only' && original.yaml && (
          <>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              <strong>{upstreamEnvName}</strong> has no release to compare;
              showing <strong>{environmentName}</strong>'s current manifest.
            </Typography>
            <YamlViewer
              value={original.yaml}
              maxHeight={height}
              showLineNumbers
            />
          </>
        )}
        {endpointDiffs.map(change => (
          <EndpointDiffSection
            key={change.name}
            open={open}
            change={change}
            environmentName={environmentName}
            upstreamEnvName={upstreamEnvName}
            height={height}
          />
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="primary">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
};
