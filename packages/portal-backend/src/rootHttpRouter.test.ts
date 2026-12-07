import { ConfigReader } from '@backstage/config';
import {
  mcpBridgeConfig,
  portalRootHttpRouterServiceFactory,
} from './rootHttpRouter';

describe('portalRootHttpRouterServiceFactory', () => {
  it('overrides the root HTTP router service', () => {
    const factory = portalRootHttpRouterServiceFactory as any;
    expect(factory.$$type).toBe('@backstage/BackendFeature');
    expect(factory.service.id).toBe('core.rootHttpRouter');
    expect(factory.service.scope).toBe('root');
  });
});

describe('mcpBridgeConfig', () => {
  const provider = { issuer: 'https://idp.example.com' };
  const withAuth = (enabled?: boolean) =>
    new ConfigReader({
      ...(enabled === undefined
        ? {}
        : { openchoreo: { features: { auth: { enabled } } } }),
      auth: { providers: { 'openchoreo-token': provider } },
    });

  it('is off without the openchoreo-token block', () => {
    expect(mcpBridgeConfig(new ConfigReader({}))).toBeUndefined();
  });

  it('is on when the block is set and the auth flag is unset', () => {
    expect(mcpBridgeConfig(withAuth())?.getString('issuer')).toBe(
      provider.issuer,
    );
  });

  it('is on when auth is enabled', () => {
    expect(mcpBridgeConfig(withAuth(true))).toBeDefined();
  });

  it('is off when auth is disabled, even with the block set', () => {
    expect(mcpBridgeConfig(withAuth(false))).toBeUndefined();
  });
});
