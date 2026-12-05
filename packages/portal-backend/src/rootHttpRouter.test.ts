import { ConfigReader } from '@backstage/config';
import {
  internalBaseUrl,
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

describe('internalBaseUrl', () => {
  it('defaults to localhost on the default port', () => {
    expect(internalBaseUrl(new ConfigReader({}))).toBe('http://localhost:7007');
  });

  it('uses localhost when the backend listens on all interfaces', () => {
    const config = new ConfigReader({
      backend: { listen: { host: '0.0.0.0', port: 8080 } },
    });
    expect(internalBaseUrl(config)).toBe('http://localhost:8080');
  });

  it('uses a specific listen host', () => {
    const config = new ConfigReader({
      backend: { listen: { host: '127.0.0.1', port: 9000 } },
    });
    expect(internalBaseUrl(config)).toBe('http://127.0.0.1:9000');
  });

  it('ignores the public base URL', () => {
    const config = new ConfigReader({
      backend: { baseUrl: 'https://portal.example.com', listen: ':7007' },
    });
    expect(internalBaseUrl(config)).toBe('http://localhost:7007');
  });
});
