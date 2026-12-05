import { useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Box, Typography } from '@material-ui/core';
import { EndpointReleaseDetailsPage } from './EndpointReleaseDetailsPage';

/**
 * Routing wrapper for `EndpointReleaseDetailsPage`. Mounted at
 * `/environments/release/:envName` by the entity tab's router, matching the
 * component's release details route.
 */
export const EndpointReleaseDetailsWrapper = () => {
  const navigate = useNavigate();
  const { envName } = useParams<{ envName: string }>();

  // Path-relative so `..` strips a URL segment instead of climbing the
  // parent route hierarchy.
  const back = useCallback(
    () => navigate('../..', { relative: 'path' }),
    [navigate],
  );

  if (!envName) {
    return (
      <Box p={3}>
        <Typography color="error">
          Missing environment name in the route.
        </Typography>
      </Box>
    );
  }

  return (
    <EndpointReleaseDetailsPage
      envName={decodeURIComponent(envName)}
      onBack={back}
    />
  );
};
