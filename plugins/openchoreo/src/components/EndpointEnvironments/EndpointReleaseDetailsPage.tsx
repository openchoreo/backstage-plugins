import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import { useApi } from '@backstage/core-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { CHOREO_ANNOTATIONS } from '@openchoreo/backstage-plugin-common';
import { DetailPageLayout } from '@openchoreo/backstage-plugin-react';
import {
  openChoreoClientApiRef,
  type EndpointEnvironment,
} from '../../api/OpenChoreoClientApi';
import {
  isForbiddenError,
  isNotFoundError,
  getErrorMessage,
} from '../../utils/errorUtils';
import { useEnvironmentPolling } from '../Environments/hooks';
import { ResourceTreeView } from '../Environments/ReleaseDataRenderer/ResourceTreeView';
import type { ResourceTreeData } from '../Environments/ReleaseDataRenderer/types';
import { envResourceName } from './endpointEnvironmentUtils';

const useStyles = makeStyles(theme => ({
  centered: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing(4),
    gap: theme.spacing(2),
    minHeight: '300px',
  },
  errorContainer: {
    padding: theme.spacing(3),
    backgroundColor: theme.palette.error.light,
    borderRadius: theme.shape.borderRadius,
    color: theme.palette.error.dark,
  },
  errorTitle: {
    fontWeight: 600,
    marginBottom: theme.spacing(1),
  },
}));

const EMPTY_TREE: ResourceTreeData = { renderedReleases: [] };

const FORBIDDEN_MESSAGE =
  'You do not have permission to view the Kubernetes artifacts. Contact your administrator.';

/**
 * The binding as the tree's root node shows it, in the flat shape the tree
 * reads: its name, environment, pinned release and status.
 */
export function endpointBindingData(
  env: EndpointEnvironment,
): Record<string, unknown> {
  return {
    name: env.bindingName,
    environment: envResourceName(env),
    releaseName: env.endpointRelease,
    status: env.status,
    statusReason: env.statusReason,
    statusMessage: env.statusMessage,
  };
}

interface EndpointReleaseDetailsPageProps {
  /** The environment's K8s name, as the route carries it. */
  envName: string;
  onBack: () => void;
}

/**
 * The live Kubernetes resources an Endpoint's binding deploys to one
 * environment, such as its routes and policies, with each resource's events
 * and definition. The Endpoint counterpart of a component's release details.
 */
export const EndpointReleaseDetailsPage = ({
  envName,
  onBack,
}: EndpointReleaseDetailsPageProps) => {
  const classes = useStyles();
  const client = useApi(openChoreoClientApiRef);
  const { entity } = useEntity();
  const namespaceName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE] ?? '';

  const [env, setEnv] = useState<EndpointEnvironment | null>(null);
  const [tree, setTree] = useState<ResourceTreeData>(EMPTY_TREE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Numbers each load; only the latest may write state. Loads overlap when
  // the environment changes mid-load or a refresh meets a poll, and can
  // finish out of order. Unmounting bumps it too, so no load writes after.
  const latestLoadRef = useRef(0);
  // Loads still running. A poll tick skips while any is, so a poll never
  // replaces a slow load or one for a newly picked environment.
  const pendingLoadsRef = useRef(0);
  // The environment on screen, for a load to compare its result with.
  const shownEnvRef = useRef<EndpointEnvironment | null>(null);

  useEffect(
    () => () => {
      latestLoadRef.current += 1;
    },
    [],
  );

  // Fetches the environment's binding, then the tree its releases deploy.
  // `shown` is this environment as the page already shows it, if it does.
  const fetchData = useCallback(
    async (shown: EndpointEnvironment | null) => {
      const envs = await client.fetchEndpointEnvironmentInfo(entity);
      const match =
        (envs ?? []).find(e => envResourceName(e) === envName) ?? null;
      if (match?.bindingName && namespaceName) {
        const nextTree = (await client.fetchEndpointResourceTree(
          namespaceName,
          match.bindingName,
        )) as ResourceTreeData | undefined;
        return { match, nextTree: nextTree ?? EMPTY_TREE };
      }
      // The environment list reads a failed binding list as no bindings, so
      // "not deployed" may only mean OpenChoreo had an error. Ask for the
      // shown binding's tree: only a 404 means it's gone. Otherwise keep the
      // shown environment, so the page and its polling carry on.
      if (shown?.bindingName && namespaceName) {
        try {
          const nextTree = (await client.fetchEndpointResourceTree(
            namespaceName,
            shown.bindingName,
          )) as ResourceTreeData | undefined;
          return { match: shown, nextTree: nextTree ?? EMPTY_TREE };
        } catch (err) {
          if (!isNotFoundError(err)) throw err;
        }
      }
      return { match, nextTree: EMPTY_TREE };
    },
    [client, entity, envName, namespaceName],
  );

  // `initial` shows the spinner, `refresh` the refresh indicator. A failed
  // `poll` keeps the last good tree instead of showing an error.
  const load = useCallback(
    async (mode: 'initial' | 'refresh' | 'poll') => {
      if (mode === 'poll' && pendingLoadsRef.current > 0) return;
      pendingLoadsRef.current += 1;
      latestLoadRef.current += 1;
      const loadId = latestLoadRef.current;
      const isLatest = () => latestLoadRef.current === loadId;
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      // A refresh or poll checks a vanished binding against the shown one.
      // An initial load (first, retry, or a new environment) takes the
      // list's answer.
      const shown =
        mode !== 'initial' &&
        shownEnvRef.current &&
        envResourceName(shownEnvRef.current) === envName
          ? shownEnvRef.current
          : null;
      try {
        const { match, nextTree } = await fetchData(shown);
        if (!isLatest()) return;
        shownEnvRef.current = match;
        setEnv(match);
        setTree(nextTree);
        setError(null);
      } catch (err) {
        if (!isLatest() || mode === 'poll') return;
        setError(
          isForbiddenError(err) ? FORBIDDEN_MESSAGE : getErrorMessage(err),
        );
      } finally {
        pendingLoadsRef.current -= 1;
        // The latest load clears both flags, including ones an earlier,
        // superseded load set.
        if (isLatest()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [fetchData, envName],
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  const poll = useCallback(() => {
    void load('poll');
  }, [load]);
  useEnvironmentPolling(Boolean(env?.bindingName), poll);

  const actions = error ? (
    <Button
      onClick={() => void load('initial')}
      color="primary"
      variant="outlined"
    >
      Retry
    </Button>
  ) : undefined;

  const renderContent = () => {
    if (loading) {
      return (
        <Box className={classes.centered}>
          <CircularProgress />
          <Typography variant="body2" color="textSecondary">
            Loading Kubernetes artifacts...
          </Typography>
        </Box>
      );
    }
    if (error) {
      return (
        <Box className={classes.errorContainer}>
          <Typography className={classes.errorTitle}>
            Error Loading Kubernetes Artifacts
          </Typography>
          <Typography variant="body2">{error}</Typography>
        </Box>
      );
    }
    if (!env?.bindingName) {
      return (
        <Box className={classes.centered}>
          <Typography variant="body2" color="textSecondary">
            The endpoint isn't deployed to this environment
          </Typography>
        </Box>
      );
    }
    return (
      <ResourceTreeView
        resourceTreeData={tree}
        releaseBindingData={endpointBindingData(env)}
        namespaceName={namespaceName}
        releaseBindingName={env.bindingName}
        onRefresh={() => void load('refresh')}
        isRefreshing={refreshing}
        bindingKind="EndpointReleaseBinding"
      />
    );
  };

  return (
    <DetailPageLayout
      title="Release Details"
      subtitle={env?.name ?? envName}
      onBack={onBack}
      actions={actions}
    >
      {renderContent()}
    </DetailPageLayout>
  );
};
