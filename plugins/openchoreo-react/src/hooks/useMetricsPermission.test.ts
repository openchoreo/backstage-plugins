import { renderHook } from '@testing-library/react';
import { useMetricsPermission } from './useMetricsPermission';

const mockUsePermission = jest.fn();
jest.mock('@backstage/plugin-permission-react', () => ({
  usePermission: (...args: any[]) => mockUsePermission(...args),
}));

const mockUseEntity = jest.fn();
jest.mock('@backstage/plugin-catalog-react', () => ({
  useEntity: () => mockUseEntity(),
}));

jest.mock('@backstage/catalog-model', () => ({
  stringifyEntityRef: () => 'component:default/test',
}));

jest.mock('@backstage/core-plugin-api', () => ({
  ...jest.requireActual('@backstage/core-plugin-api'),
  useApi: () => ({}),
  discoveryApiRef: {},
  fetchApiRef: {},
}));

const entityOfKind = (kind: string, name: string) => ({
  entity: {
    apiVersion: 'backstage.io/v1alpha1',
    kind,
    metadata: { name, namespace: 'default' },
  },
});

describe('useMetricsPermission', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseEntity.mockReturnValue(entityOfKind('Component', 'test'));
  });

  it('returns canViewMetrics=true when allowed', () => {
    mockUsePermission.mockReturnValue({ allowed: true, loading: false });
    const { result } = renderHook(() => useMetricsPermission());

    expect(result.current.canViewMetrics).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.deniedTooltip).toBe('');
    expect(result.current.permissionName).toBeTruthy();
  });

  it('returns loading=true during permission check', () => {
    mockUsePermission.mockReturnValue({ allowed: false, loading: true });
    const { result } = renderHook(() => useMetricsPermission());

    expect(result.current.loading).toBe(true);
    expect(result.current.deniedTooltip).toBe('');
  });

  it('returns denied tooltip when not allowed', () => {
    mockUsePermission.mockReturnValue({ allowed: false, loading: false });
    const { result } = renderHook(() => useMetricsPermission());

    expect(result.current.canViewMetrics).toBe(false);
    expect(result.current.deniedTooltip).toBe(
      'You do not have permission to view metrics of this component.',
    );
  });

  it('returns denied tooltip for project when entity kind is System', () => {
    mockUseEntity.mockReturnValue(entityOfKind('System', 'test-project'));
    mockUsePermission.mockReturnValue({ allowed: false, loading: false });
    const { result } = renderHook(() => useMetricsPermission());

    expect(result.current.deniedTooltip).toBe(
      'You do not have permission to view metrics of this project.',
    );
  });

  it('returns denied tooltip for resource when entity kind is Resource', () => {
    mockUseEntity.mockReturnValue(entityOfKind('Resource', 'cache'));
    mockUsePermission.mockReturnValue({ allowed: false, loading: false });
    const { result } = renderHook(() => useMetricsPermission());

    expect(result.current.deniedTooltip).toBe(
      'You do not have permission to view metrics of this resource.',
    );
  });

  it('passes entity resource ref to usePermission', () => {
    mockUsePermission.mockReturnValue({ allowed: true, loading: false });
    renderHook(() => useMetricsPermission());

    expect(mockUsePermission).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceRef: 'component:default/test',
      }),
    );
  });
});
