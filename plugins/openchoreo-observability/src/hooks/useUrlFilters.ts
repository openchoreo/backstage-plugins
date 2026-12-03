import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Filters, MetricsViewMode } from '../types';
import { Environment } from '@openchoreo/backstage-plugin-react';
import { useAutoSelectFirstEnvironment } from './useAutoSelectFirstEnvironment';
import { parseUrlTimeRange, writeUrlTimeRange } from '../utils/urlTimeRange';

interface UseUrlFiltersOptions {
  /** Available environments to map names to objects */
  environments: Environment[];
  /** Time range used when the URL has none (defaults to '10m') */
  defaultTimeRange?: string;
}

/**
 * Hook for managing observability filters synced to URL query parameters.
 *
 * Query parameters:
 * - `env`: Environment name
 * - `timeRange`: Time range value (defaults to '10m')
 * - `components`: Comma-separated component IDs
 * - `q`: Search query string
 * - `view`: Project metrics view, `total` or `breakdown`. Absent on every
 *   other page, and absent from a link written before the view existed. The
 *   page derives the default in that case.
 *
 * @example
 * ```tsx
 * const { filters, updateFilters, resetFilters } = useUrlFilters({
 *   environments,
 * });
 *
 * // Read filter values
 * console.log(filters.environment, filters.timeRange);
 *
 * // Update filters (writes to URL)
 * updateFilters({ timeRange: '24h' });
 * ```
 */
export function useUrlFilters({
  environments,
  defaultTimeRange,
}: UseUrlFiltersOptions) {
  const [searchParams, setSearchParams] = useSearchParams();

  // Parse filters from URL
  const filters = useMemo<Filters>(() => {
    const envName = searchParams.get('env');
    const components =
      searchParams.get('components')?.split(',').filter(Boolean) || [];
    const searchQuery = searchParams.get('q') || '';
    const viewParam = searchParams.get('view');
    const view =
      viewParam === 'total' || viewParam === 'breakdown'
        ? (viewParam as MetricsViewMode)
        : undefined;

    // Find environment by name
    const environment = envName
      ? environments.find(
          e =>
            e.name === envName ||
            e.displayName === envName ||
            e.name.toLowerCase() === envName.toLowerCase(),
        ) || (null as unknown as Environment)
      : (null as unknown as Environment);

    return {
      environment,
      ...parseUrlTimeRange(searchParams, defaultTimeRange),
      components,
      searchQuery,
      view,
    };
  }, [searchParams, environments, defaultTimeRange]);

  // Auto-select first environment if none selected or URL has a stale env name
  useAutoSelectFirstEnvironment(environments, searchParams, setSearchParams);

  // Update URL when filters change
  const updateFilters = useCallback(
    (newFilters: Partial<Filters>) => {
      const newParams = new URLSearchParams(searchParams);

      if (newFilters.environment !== undefined) {
        if (newFilters.environment) {
          newParams.set('env', newFilters.environment.name);
        } else {
          newParams.delete('env');
        }
      }

      writeUrlTimeRange(newParams, newFilters, defaultTimeRange);

      if (newFilters.components !== undefined) {
        if (newFilters.components.length > 0) {
          newParams.set('components', newFilters.components.join(','));
        } else {
          newParams.delete('components');
        }
      }

      if (newFilters.view !== undefined) {
        newParams.set('view', newFilters.view);
      }

      if (newFilters.searchQuery !== undefined) {
        if (newFilters.searchQuery) {
          newParams.set('q', newFilters.searchQuery);
        } else {
          newParams.delete('q');
        }
      }

      setSearchParams(newParams, { replace: true });
    },
    [searchParams, setSearchParams, defaultTimeRange],
  );

  // Reset filters to defaults
  const resetFilters = useCallback(() => {
    const newParams = new URLSearchParams();
    if (environments.length > 0) {
      newParams.set('env', environments[0].name);
    }
    setSearchParams(newParams, { replace: true });
  }, [environments, setSearchParams]);

  return { filters, updateFilters, resetFilters };
}
