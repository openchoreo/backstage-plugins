import { act, renderHook } from '@testing-library/react';
import { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Environment } from '@openchoreo/backstage-plugin-react';
import { useUrlFiltersForIncidents } from './useUrlFiltersForIncidents';

const environments = [
  { name: 'dev', displayName: 'Dev' },
  { name: 'prod', displayName: 'Prod' },
] as Environment[];

function renderWithUrl(initialUrl: string, defaultTimeRange?: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[initialUrl]}>{children}</MemoryRouter>
  );
  return renderHook(
    () => ({
      ...useUrlFiltersForIncidents({ environments, defaultTimeRange }),
      search: useLocation().search,
    }),
    { wrapper },
  );
}

describe('useUrlFiltersForIncidents default time range', () => {
  it('falls back to 10m when no default is given', () => {
    const { result } = renderWithUrl('/?env=dev');

    expect(result.current.filters.timeRange).toBe('10m');
  });

  it('uses the given default when the URL has no time range', () => {
    const { result } = renderWithUrl('/?env=dev', '7d');

    expect(result.current.filters.timeRange).toBe('7d');
  });

  it('lets an explicit URL time range win over the default', () => {
    const { result } = renderWithUrl('/?env=dev&timeRange=1h', '7d');

    expect(result.current.filters.timeRange).toBe('1h');
  });

  it('keeps the default out of the URL when selected', () => {
    const { result } = renderWithUrl('/?env=dev&timeRange=1h', '7d');

    act(() => result.current.updateFilters({ timeRange: '7d' }));

    expect(result.current.search).not.toContain('timeRange');
    expect(result.current.filters.timeRange).toBe('7d');
  });

  it('writes a non-default time range to the URL', () => {
    const { result } = renderWithUrl('/?env=dev', '7d');

    act(() => result.current.updateFilters({ timeRange: '10m' }));

    expect(result.current.search).toContain('timeRange=10m');
    expect(result.current.filters.timeRange).toBe('10m');
  });
});
