import {
  Box,
  Button,
  CircularProgress,
  IconButton,
  Tooltip,
  Typography,
} from '@material-ui/core';
import SettingsOutlinedIcon from '@material-ui/icons/SettingsOutlined';
import CloseIcon from '@material-ui/icons/Close';
import clsx from 'clsx';
import { useEndpointPromoteToEnvPermission } from '@openchoreo/backstage-plugin-react';
import type { EndpointEnvironment } from '../../api/OpenChoreoClientApi';
import {
  useResourceEnvironmentDetailPanelStyles,
  useResourceSetupCardCompactStyles,
} from '../ResourceEnvironments/styles';
import { useEndpointEnvironmentsContext } from './EndpointEnvironmentsContext';
import { envResourceName } from './endpointEnvironmentUtils';
import { EndpointBackendsSection } from './EndpointBackendsSection';
import type { useAwaitEndpointRelease } from './useAwaitEndpointRelease';

/** Compact Set up tile at the start of the Endpoint deploy canvas. */
export const EndpointSetupCard = ({ selected }: { selected: boolean }) => {
  const classes = useResourceSetupCardCompactStyles();
  return (
    <Box
      className={clsx(classes.setupCard, { [classes.cardSelected]: selected })}
    >
      <Box className={classes.titleRow}>
        <SettingsOutlinedIcon className={classes.titleIcon} />
        <Typography className={classes.title}>Set up</Typography>
      </Box>
      <Typography className={classes.hint}>
        Manage backends and deploy
      </Typography>
    </Box>
  );
};

/**
 * What the Set up pane says about deploying the latest release to the first
 * environment. When that environment already runs the latest release but
 * isn't ready, it says so with the reason rather than pointing at promotion.
 */
export function setupDescription(
  firstEnvironment: EndpointEnvironment,
): string {
  const latest = firstEnvironment.latestRelease;
  const env = firstEnvironment.name;
  if (!latest) {
    return 'This endpoint has no release yet. Releases are cut once the endpoint and its type are valid; check its status on the Overview tab.';
  }
  if (firstEnvironment.endpointRelease === latest) {
    const reason = (
      firstEnvironment.statusMessage ||
      firstEnvironment.statusReason ||
      ''
    ).trim();
    // ": <reason>." — or just "." without one; the reason keeps its own
    // closing punctuation when it has some.
    const because = reason
      ? `: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}`
      : '.';
    if (firstEnvironment.status === 'Failed') {
      return `${env} runs the latest release, ${latest}, but it failed${because} Fix the cause, for example a backend on this tab, before promoting it.`;
    }
    if (firstEnvironment.status === 'NotReady') {
      return `${env} runs the latest release, ${latest}, but it isn't ready yet${because}`;
    }
    return `${env} already runs the latest release, ${latest}. Promote it forward from the pipeline.`;
  }
  if (firstEnvironment.endpointRelease) {
    return `${env} runs ${firstEnvironment.endpointRelease}. Deploy the latest release, ${latest}, to update it.`;
  }
  return `Deploy the latest release, ${latest}, to ${env}, the first environment in the pipeline.`;
}

/**
 * Right-pane body for the Set up tile: the Endpoint's backends, changed here,
 * and the deploy of its latest release to the first environment in the
 * pipeline, from where it is promoted forward. Every change to the Endpoint
 * cuts a new release: while it's being cut, the pane shows it in progress,
 * then the updated backends with the new release to deploy. The wait itself
 * lives in the list, which stays mounted while the pane comes and goes.
 */
export const EndpointSetupDetailPane = ({
  firstEnvironment,
  releaseAwait,
  onClose,
}: {
  firstEnvironment: EndpointEnvironment;
  releaseAwait: ReturnType<typeof useAwaitEndpointRelease>;
  onClose: () => void;
}) => {
  const classes = useResourceEnvironmentDetailPanelStyles();
  const { pendingAction, onPromote } = useEndpointEnvironmentsContext();
  const targetEnv = envResourceName(firstEnvironment);
  const { canPromote, loading, deniedTooltip } =
    useEndpointPromoteToEnvPermission(targetEnv);

  const latest = firstEnvironment.latestRelease;
  const {
    awaitingNewRelease,
    unconfirmed,
    beginAwaitingNewRelease,
    retryAwait,
    stopAwaiting,
  } = releaseAwait;
  const onLatest =
    Boolean(latest) && firstEnvironment.endpointRelease === latest;
  const isDeploying =
    pendingAction?.kind === 'promote' && pendingAction.env === targetEnv;

  const description = setupDescription(firstEnvironment);

  return (
    <Box className={classes.panel}>
      <Box className={classes.setupHeader}>
        <Box className={classes.headerTopRow}>
          <Box className={classes.headerNameRow}>
            <SettingsOutlinedIcon
              className={classes.headerKindIcon}
              fontSize="small"
              aria-hidden
            />
            <Typography className={classes.envName}>Set up</Typography>
          </Box>
          <IconButton
            size="small"
            onClick={onClose}
            aria-label="Close detail panel"
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>

      <Box className={classes.setupBody}>
        <EndpointBackendsSection
          awaiting={awaitingNewRelease}
          onChanged={beginAwaitingNewRelease}
        />

        <Box mt={3}>
          <Typography variant="subtitle2" gutterBottom>
            Release
          </Typography>
          {unconfirmed && (
            <Box
              display="flex"
              alignItems="center"
              gridGap={8}
              role="status"
              aria-live="polite"
            >
              <Typography variant="body2" color="textSecondary">
                The new release hasn't shown up yet.
              </Typography>
              <Button size="small" color="primary" onClick={retryAwait}>
                Check again
              </Button>
              <Button size="small" onClick={stopAwaiting}>
                Stop waiting
              </Button>
            </Box>
          )}
          {awaitingNewRelease && !unconfirmed && (
            <Box
              display="flex"
              alignItems="center"
              gridGap={8}
              role="status"
              aria-live="polite"
            >
              <CircularProgress size={14} />
              <Typography variant="body2" color="textSecondary">
                New release in progress…
              </Typography>
            </Box>
          )}
          {!awaitingNewRelease && (
            <Typography variant="body2" color="textSecondary">
              {description}
            </Typography>
          )}
        </Box>

        <Box mt="auto" pt={2} display="flex" justifyContent="flex-end">
          <Tooltip
            title={!canPromote && !loading ? deniedTooltip : ''}
            disableHoverListener={canPromote || loading}
          >
            <span>
              <Button
                variant="contained"
                color="primary"
                disabled={
                  !latest ||
                  onLatest ||
                  isDeploying ||
                  awaitingNewRelease ||
                  loading ||
                  !canPromote
                }
                onClick={() => latest && void onPromote(targetEnv, latest)}
              >
                {isDeploying ? 'Deploying...' : 'Deploy'}
              </Button>
            </span>
          </Tooltip>
        </Box>
      </Box>
    </Box>
  );
};
