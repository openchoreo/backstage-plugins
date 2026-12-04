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
import { isForbiddenError, getErrorMessage } from '../../utils/errorUtils';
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
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  // Loads the environment's binding, then the tree its releases deploy.
  // Throws on failure so each caller decides how to surface it.
  const load = useCallback(async () => {
    const envs = await client.fetchEndpointEnvironmentInfo(entity);
    const match =
      (envs ?? []).find(e => envResourceName(e) === envName) ?? null;
    const nextTree =
      match?.bindingName && namespaceName
        ? ((await client.fetchEndpointResourceTree(
            namespaceName,
            match.bindingName,
          )) as ResourceTreeData | undefined)
        : undefined;
    if (cancelledRef.current) return;
    setEnv(match);
    setTree(nextTree ?? EMPTY_TREE);
    setError(null);
  }, [client, entity, envName, namespaceName]);

  const loadWithState = useCallback(async () => {
    setLoading(true);
    try {
      await load();
    } catch (err) {
      if (!cancelledRef.current) {
        setError(
          isForbiddenError(err) ? FORBIDDEN_MESSAGE : getErrorMessage(err),
        );
      }
    } finally {
      if (!cancelledRef.current) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void loadWithState();
  }, [loadWithState]);

  // Background polling keeps the last good tree on a failed poll.
  const poll = useCallback(() => {
    void load().catch(() => undefined);
  }, [load]);
  useEnvironmentPolling(Boolean(env?.bindingName), poll);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } catch (err) {
      if (!cancelledRef.current) {
        setError(
          isForbiddenError(err) ? FORBIDDEN_MESSAGE : getErrorMessage(err),
        );
      }
    } finally {
      if (!cancelledRef.current) setRefreshing(false);
    }
  }, [load]);

  const actions = error ? (
    <Button
      onClick={() => void loadWithState()}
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
        onRefresh={() => void handleRefresh()}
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
