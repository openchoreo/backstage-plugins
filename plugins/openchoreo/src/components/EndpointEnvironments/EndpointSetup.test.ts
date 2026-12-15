import type { EndpointEnvironment } from '../../api/OpenChoreoClientApi';
import { setupDescription } from './EndpointSetup';

const env = (over: Partial<EndpointEnvironment>): EndpointEnvironment => ({
  name: 'Development',
  latestRelease: 'tp-a-api-2',
  endpointRelease: 'tp-a-api-2',
  status: 'Ready',
  ...over,
});

describe('setupDescription', () => {
  it('points at promotion when the first environment runs the latest release and is ready', () => {
    expect(setupDescription(env({}))).toBe(
      'Development already runs the latest release, tp-a-api-2. Promote it forward from the pipeline.',
    );
  });

  it('says the latest release failed, with the reason, instead of pointing at promotion', () => {
    const text = setupDescription(
      env({
        status: 'Failed',
        statusReason: 'BackendsUnresolved',
        statusMessage: 'Backend(s) not available in environment "development"',
      }),
    );
    expect(text).toBe(
      'Development runs the latest release, tp-a-api-2, but it failed: Backend(s) not available in environment "development". Fix the cause, for example a backend on this tab, before promoting it.',
    );
    expect(text).not.toContain('Promote it forward');
  });

  it('falls back to the reason when a failed environment has no message', () => {
    expect(
      setupDescription(
        env({ status: 'Failed', statusReason: 'RenderingFailed' }),
      ),
    ).toContain('but it failed: RenderingFailed. Fix the cause');
  });

  it("keeps a reason's own closing punctuation", () => {
    expect(
      setupDescription(
        env({ status: 'NotReady', statusMessage: 'Waiting for the gateway.' }),
      ),
    ).toBe(
      "Development runs the latest release, tp-a-api-2, but it isn't ready yet: Waiting for the gateway.",
    );
  });

  it('says only that it failed when there is no reason', () => {
    expect(setupDescription(env({ status: 'Failed' }))).toBe(
      'Development runs the latest release, tp-a-api-2, but it failed. Fix the cause, for example a backend on this tab, before promoting it.',
    );
  });

  it("says the latest release isn't ready yet while it rolls out", () => {
    const text = setupDescription(env({ status: 'NotReady' }));
    expect(text).toBe(
      "Development runs the latest release, tp-a-api-2, but it isn't ready yet.",
    );
  });

  it('offers to deploy the latest release over an older one', () => {
    expect(setupDescription(env({ endpointRelease: 'tp-a-api-1' }))).toBe(
      'Development runs tp-a-api-1. Deploy the latest release, tp-a-api-2, to update it.',
    );
  });

  it('offers the first deploy when nothing runs yet', () => {
    expect(
      setupDescription(env({ endpointRelease: undefined, status: undefined })),
    ).toContain('Deploy the latest release, tp-a-api-2, to Development');
  });
});
