import { deriveWorkflowRunStatus } from './WorkflowService';

describe('deriveWorkflowRunStatus', () => {
  it('returns Failed when WorkflowCompleted is False with a failure reason', () => {
    expect(
      deriveWorkflowRunStatus({
        status: {
          conditions: [
            {
              type: 'WorkflowCompleted',
              status: 'False',
              reason: 'ParameterResolutionFailed',
            },
          ],
        },
      }),
    ).toBe('Failed');
  });

  it('does not return Failed when WorkflowCompleted is False with WorkflowPending or WorkflowRunning', () => {
    expect(
      deriveWorkflowRunStatus({
        status: {
          conditions: [
            {
              type: 'WorkflowCompleted',
              status: 'False',
              reason: 'WorkflowPending',
            },
          ],
        },
      }),
    ).not.toBe('Failed');

    expect(
      deriveWorkflowRunStatus({
        status: {
          conditions: [
            {
              type: 'WorkflowCompleted',
              status: 'False',
              reason: 'WorkflowRunning',
            },
          ],
        },
      }),
    ).not.toBe('Failed');
  });

  it('returns Failed when WorkflowFailed condition has status True', () => {
    expect(
      deriveWorkflowRunStatus({
        status: {
          conditions: [
            {
              type: 'WorkflowFailed',
              status: 'True',
              reason: 'ExecutionError',
            },
          ],
        },
      }),
    ).toBe('Failed');
  });

  it('does not return Failed when WorkflowFailed condition has status False', () => {
    expect(
      deriveWorkflowRunStatus({
        status: {
          conditions: [
            {
              type: 'WorkflowFailed',
              status: 'False',
            },
          ],
        },
      }),
    ).not.toBe('Failed');
  });
});
