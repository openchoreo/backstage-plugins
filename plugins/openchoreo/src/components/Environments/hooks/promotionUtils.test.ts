import type { Environment } from './useEnvironmentData';
import { isAlreadyPromoted } from './promotionUtils';

const env = (
  name: string,
  releaseName?: string,
  endpointReleases?: Record<string, string>,
): Environment => ({
  name,
  deployment: { releaseName },
  endpoints: [],
  ...(endpointReleases && { endpointReleases }),
});

describe('isAlreadyPromoted', () => {
  it('is promoted when the target runs the same release and Endpoint releases', () => {
    const dev = env('Development', 'r2', { 'tp-a-api': 'e2' });
    const staging = env('Staging', 'r2', { 'tp-a-api': 'e2' });
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(true);
  });

  it('is not promoted when the component release differs', () => {
    const dev = env('Development', 'r2');
    const staging = env('Staging', 'r1');
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(false);
  });

  it('is not promoted when only an Endpoint changed', () => {
    const dev = env('Development', 'r2', { 'tp-a-api': 'e3' });
    const staging = env('Staging', 'r2', { 'tp-a-api': 'e2' });
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(false);
  });

  it('is not promoted when an Endpoint deployed in the source is missing from the target', () => {
    const dev = env('Development', 'r2', { 'tp-a-api': 'e2', 'tp-a-ws': 'w1' });
    const staging = env('Staging', 'r2', { 'tp-a-api': 'e2' });
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(false);
  });

  it('ignores Endpoints the source has not deployed', () => {
    const dev = env('Development', 'r2', {});
    const staging = env('Staging', 'r2', { 'tp-a-api': 'e1' });
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(true);
  });

  it('is not promoted while the target still has a deleted Endpoint bound', () => {
    // Promoting the release without its workload endpoint failed to unbind it.
    const dev = {
      ...env('Development', 'r2', {}),
      deletedEndpoints: ['tp-a-ws'],
    };
    const staging = env('Staging', 'r2', { 'tp-a-ws': 'w1' });
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(false);
  });

  it('is promoted once a deleted Endpoint is gone from the target, though the source still has it', () => {
    const dev = {
      ...env('Development', 'r2', { 'tp-a-ws': 'w1' }),
      deletedEndpoints: ['tp-a-ws'],
    };
    const staging = env('Staging', 'r2', {});
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(true);
  });

  it("is not promoted when the Endpoint releases couldn't be read", () => {
    const dev = { ...env('Development', 'r2'), endpointReleasesUnknown: true };
    const staging = {
      ...env('Staging', 'r2'),
      endpointReleasesUnknown: true,
    };
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(false);
  });

  it('is not promoted when the target has no release yet', () => {
    const dev = env('Development', 'r2');
    const staging = env('Staging');
    expect(isAlreadyPromoted(dev, 'Staging', [dev, staging])).toBe(false);
  });
});
