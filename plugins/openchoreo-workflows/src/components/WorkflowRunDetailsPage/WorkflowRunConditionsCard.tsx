import {
  Box,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@material-ui/core';
import { InfoCard } from '@backstage/core-components';
import type { WorkflowRunCondition } from '../../types';

const CONDITION_CHIP_STYLES: Record<
  string,
  { backgroundColor: string; color: string }
> = {
  True: { backgroundColor: '#e6f4ea', color: '#137333' },
  False: { backgroundColor: '#fce8e6', color: '#c5221f' },
};

const DEFAULT_CONDITION_CHIP_STYLE = {
  backgroundColor: '#e8f0fe',
  color: '#1967d2',
};

interface WorkflowRunConditionsCardProps {
  conditions?: WorkflowRunCondition[];
  className?: string;
}

export const WorkflowRunConditionsCard = ({
  conditions,
  className,
}: WorkflowRunConditionsCardProps) => {
  if (!conditions || conditions.length === 0) {
    return null;
  }

  return (
    <Box className={className} mt={3}>
      <InfoCard title="Conditions">
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell scope="col">Type</TableCell>
                <TableCell scope="col">Status</TableCell>
                <TableCell scope="col">Reason</TableCell>
                <TableCell scope="col">Message</TableCell>
                <TableCell scope="col">Last Transition</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {conditions.map((condition, index) => (
                <TableRow key={`${condition.type}-${index}`}>
                  <TableCell>
                    <Typography variant="body2" style={{ fontWeight: 500 }}>
                      {condition.type}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={condition.status}
                      size="small"
                      style={
                        CONDITION_CHIP_STYLES[condition.status] ??
                        DEFAULT_CONDITION_CHIP_STYLE
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">
                      {condition.reason ?? '-'}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography
                      variant="body2"
                      style={{
                        maxWidth: 400,
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-wrap',
                        fontFamily: 'monospace',
                      }}
                    >
                      {condition.message ?? '-'}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">
                      {condition.lastTransitionTime
                        ? new Date(
                            condition.lastTransitionTime,
                          ).toLocaleString()
                        : '-'}
                    </Typography>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </InfoCard>
    </Box>
  );
};
