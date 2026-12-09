import { FC, MouseEvent, ReactNode, useState } from 'react';
import {
  Typography,
  Chip,
  Box,
  Collapse,
  IconButton,
  Tooltip,
} from '@material-ui/core';
import FileCopyOutlined from '@material-ui/icons/FileCopyOutlined';
import { Link } from '@backstage/core-components';
import {
  MAIN_RELEASE_LINE,
  toStoredReleaseLine,
} from '@openchoreo/backstage-plugin-common';
import { LogEntry as LogEntryType, LogEntryField } from './types';
import { useLogEntryStyles } from './styles';
import { getColumnStyle } from './columns';

/**
 * Render-prop slot for a per-row action button (assistant integration,
 * "open in external tool", etc.). The host app supplies this from
 * outside the plugin so observability stays free of cross-plugin
 * coupling. When omitted, no action button is rendered.
 */
export type RenderLogRowAction = (
  log: LogEntryType,
  getLogsSnapshot?: () => LogEntryType[],
) => ReactNode;

interface LogEntryProps {
  log: LogEntryType;
  selectedFields: LogEntryField[];
  environmentName?: string;
  projectName?: string;
  componentName?: string;
  /**
   * Whether this row is currently expanded. Controlled by the parent so that
   * expansion survives the virtualizer unmounting the row off-screen.
   */
  expanded: boolean;
  /**
   * Called when the user clicks the summary row to expand or collapse it.
   */
  onToggleExpand: () => void;
  /**
   * Stable callback (typically backed by a ref) returning the table's
   * current log rows. Forwarded to ``renderRowAction`` so an assistant
   * integration can skip a first round-trip by prefetching what the
   * user is staring at. The closure-via-ref shape keeps row re-renders
   * cheap when new logs stream in — children see a stable reference.
   */
  getLogsSnapshot?: () => LogEntryType[];
  renderRowAction?: RenderLogRowAction;
  /**
   * Builds the link to a component's logs page, scoped to the release line
   * that wrote the entry (undefined for the main line). When set, the
   * component name column links there; project-level logs supply it.
   */
  getComponentLogsUrl?: (
    componentName: string,
    releaseLineName?: string,
  ) => string;
}

export const LogEntry: FC<LogEntryProps> = ({
  log,
  selectedFields,
  environmentName,
  projectName,
  componentName,
  expanded,
  onToggleExpand,
  getLogsSnapshot,
  renderRowAction,
  getComponentLogsUrl,
}) => {
  const classes = useLogEntryStyles();
  const [copySuccess, setCopySuccess] = useState(false);

  const handleCopyLog = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();

    // Check if clipboard API is available
    if (!navigator.clipboard?.writeText) {
      // Clipboard API not supported or not in secure context
      return;
    }

    try {
      await navigator.clipboard.writeText(log.log ?? '');
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch (err) {
      // Silent fail - clipboard operation failed
      // Could be due to permissions or other issues
    }
  };

  const getLogLevelChipClass = (level: string) => {
    switch (level) {
      case 'ERROR':
        return classes.errorChip;
      case 'WARN':
        return classes.warnChip;
      case 'INFO':
        return classes.infoChip;
      case 'DEBUG':
        return classes.debugChip;
      case 'UNDEFINED':
        return classes.undefinedChip;
      default:
        return '';
    }
  };

  const formatTimestamp = (timestamp: string): string => {
    return new Date(timestamp).toLocaleString();
  };

  return (
    <Box
      className={`${classes.logRow} ${expanded ? classes.expandedRow : ''}`}
      role="row"
    >
      <Box className={classes.logRowMain} onClick={onToggleExpand}>
        {selectedFields.map(field => {
          if (field === LogEntryField.Timestamp) {
            return (
              <Box
                key={field}
                style={getColumnStyle(field)}
                className={`${classes.cell} ${classes.monospaceCell}`}
              >
                {formatTimestamp(log.timestamp ?? '')}
              </Box>
            );
          }

          if (field === LogEntryField.LogLevel) {
            return (
              <Box
                key={field}
                style={getColumnStyle(field)}
                className={classes.cell}
              >
                <Chip
                  label={log.level}
                  size="small"
                  className={`${classes.logLevelChip} ${getLogLevelChipClass(
                    log.level ?? '',
                  )}`}
                />
              </Box>
            );
          }

          if (field === LogEntryField.ComponentName) {
            const name = log.metadata?.componentName ?? componentName ?? '';
            const releaseLine = toStoredReleaseLine(
              log.metadata?.releaseLineName,
            );
            return (
              <Box
                key={field}
                style={getColumnStyle(field)}
                className={`${classes.cell} ${classes.monospaceCell}`}
              >
                {name && getComponentLogsUrl ? (
                  <Link
                    to={getComponentLogsUrl(name, releaseLine)}
                    title={
                      releaseLine
                        ? `View logs for ${name} (${releaseLine})`
                        : `View logs for ${name}`
                    }
                    // Follow the link without also expanding the row.
                    onClick={event => event.stopPropagation()}
                  >
                    {name}
                  </Link>
                ) : (
                  name
                )}
              </Box>
            );
          }

          if (field === LogEntryField.ReleaseLine) {
            return (
              <Box
                key={field}
                style={getColumnStyle(field)}
                className={`${classes.cell} ${classes.monospaceCell}`}
              >
                {log.metadata?.releaseLineName || MAIN_RELEASE_LINE}
              </Box>
            );
          }

          return (
            <Box
              key={field}
              style={getColumnStyle(field)}
              className={`${classes.cell} ${classes.logCell}`}
            >
              <Box className={classes.logCellContent}>
                <Box className={classes.logTextContainer}>
                  <Typography
                    className={`${classes.logMessage} ${
                      expanded ? classes.expandedLogMessage : ''
                    }`}
                  >
                    {log.log}
                  </Typography>
                </Box>
                <Box
                  className={`${classes.logActionColumn} ${classes.hoverActionButton}`}
                >
                  <Tooltip title={copySuccess ? 'Copied!' : 'Copy log message'}>
                    <IconButton
                      className={classes.copyButton}
                      onClick={handleCopyLog}
                      size="small"
                    >
                      <FileCopyOutlined fontSize="inherit" />
                    </IconButton>
                  </Tooltip>
                  {/* Host-supplied per-row action (e.g. assistant
                      "Investigate" button). Injected from outside this
                      plugin so observability owns no cross-plugin
                      dependency. Falsy renderRowAction → nothing
                      mounts, identical to the slot being absent. */}
                  {renderRowAction?.(log, getLogsSnapshot)}
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>

      {expanded && (
        <Collapse in={expanded} timeout="auto" unmountOnExit>
          <Box className={classes.expandedContent}>
            <Typography className={classes.expandedSectionTitle} gutterBottom>
              Full Log Message
            </Typography>
            <Box className={classes.fullLogMessage}>{log.log}</Box>

            <Box className={classes.metadataSection}>
              <Typography
                className={`${classes.metadataTitle} ${classes.expandedSectionTitle}`}
              >
                Metadata
              </Typography>

              <Box className={classes.metadataBox}>
                <Box className={classes.metadataGrid}>
                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>
                      Environment Name:
                    </span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.environmentName ?? environmentName}
                    </span>
                  </Box>

                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>
                      Environment UID:
                    </span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.environmentUid}
                    </span>
                  </Box>

                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>Project Name:</span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.projectName ?? projectName}
                    </span>
                  </Box>

                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>Project UID:</span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.projectUid}
                    </span>
                  </Box>

                  {log.metadata?.resourceName ? (
                    <>
                      <Box className={classes.metadataItem}>
                        <span className={classes.metadataKey}>
                          Resource Name:
                        </span>
                        <span className={classes.metadataValue}>
                          {log.metadata.resourceName}
                        </span>
                      </Box>

                      <Box className={classes.metadataItem}>
                        <span className={classes.metadataKey}>
                          Resource UID:
                        </span>
                        <span className={classes.metadataValue}>
                          {log.metadata.resourceUid}
                        </span>
                      </Box>
                    </>
                  ) : (
                    <>
                      <Box className={classes.metadataItem}>
                        <span className={classes.metadataKey}>
                          Component Name:
                        </span>
                        <span className={classes.metadataValue}>
                          {log.metadata?.componentName ?? componentName}
                        </span>
                      </Box>

                      <Box className={classes.metadataItem}>
                        <span className={classes.metadataKey}>
                          Component UID:
                        </span>
                        <span className={classes.metadataValue}>
                          {log.metadata?.componentUid}
                        </span>
                      </Box>
                    </>
                  )}

                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>Pod Name:</span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.podName}
                    </span>
                  </Box>

                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>Pod Namespace:</span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.podNamespace}
                    </span>
                  </Box>

                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>Namespace:</span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.namespaceName}
                    </span>
                  </Box>

                  <Box className={classes.metadataItem}>
                    <span className={classes.metadataKey}>Container:</span>
                    <span className={classes.metadataValue}>
                      {log.metadata?.containerName}
                    </span>
                  </Box>
                </Box>
              </Box>
            </Box>
          </Box>
        </Collapse>
      )}
    </Box>
  );
};
