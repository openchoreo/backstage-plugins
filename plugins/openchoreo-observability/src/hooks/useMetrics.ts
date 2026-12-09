import { useApi } from '@backstage/core-plugin-api';
import { observabilityApiRef } from '../api/ObservabilityApi';
import { Filters, HttpMetrics, MetricType, ResourceMetrics } from '../types';
import { Entity } from '@backstage/catalog-model';
import { CHOREO_ANNOTATIONS } from '@openchoreo/backstage-plugin-common';
import {
  calculateTimeRange,
  useOpenChoreoQuery,
} from '@openchoreo/backstage-plugin-react';
import {
  componentDefaultReleaseLine,
  useSelectedReleaseLine,
} from './useSelectedReleaseLine';
import { calculateStep } from '../components/Metrics/utils';
import { entityResourceName, isResourceEntity } from '../utils/entityResource';

export function useMetrics(
  filters: Filters,
  /**
   * A Component entity scopes the query to that component, and a Resource
   * entity to that Resource. A Project (System) entity carries neither, so the
   * observer returns the project-wide aggregate in the same schema — which is
   * what the project Metrics tab renders.
   */
  entity: Entity,
  namespaceName: string,
  project: string,
  metricType: MetricType = 'resource',
  /**
   * Consumer-supplied gate — the page only wants metrics fetched once its own
   * preconditions hold (metrics-view permission, HTTP-metrics enabled). Folded
   * into the query's `enabled` so no request fires while the gate is false,
   * preserving the old imperative "call fetchMetrics() only when allowed" flow.
   * @default true
   */
  enabled: boolean = true,
) {
  const observabilityApi = useApi(observabilityApiRef);
  const releaseLine = useSelectedReleaseLine(
    componentDefaultReleaseLine(entity),
  );

  const componentName =
    entity.metadata.annotations?.[CHOREO_ANNOTATIONS.COMPONENT];
  const resourceName = entityResourceName(entity);
  // A Resource entity without its Resource annotation must not fall back to
  // the project-wide query that a System entity makes.
  const scopeKnown = !isResourceEntity(entity) || !!resourceName;

  const { data, loading, isRefetching, error, refetch } = useOpenChoreoQuery<
    ResourceMetrics | HttpMetrics
  >(
    [
      'metrics',
      namespaceName,
      project,
      filters.environment?.name ?? null,
      // `null` for the project-wide query keeps it in its own cache slot rather
      // than colliding with a component-scoped one.
      componentName ?? null,
      resourceName ?? null,
      // Keeps a Resource without a name out of the project query's slot, whose
      // cached data a disabled query would otherwise still return.
      scopeKnown,
      releaseLine ?? null,
      filters.timeRange,
      filters.customStartTime,
      filters.customEndTime,
      metricType,
    ],
    () => {
      // A manual refetch runs even while the query is disabled.
      if (!scopeKnown) {
        throw new Error(
          `This Resource has no ${CHOREO_ANNOTATIONS.RESOURCE} annotation`,
        );
      }
      const { startTime, endTime } = calculateTimeRange(filters.timeRange, {
        startTime: filters.customStartTime,
        endTime: filters.customEndTime,
      });
      const step = calculateStep(filters.timeRange, startTime, endTime);

      return observabilityApi.getMetrics(
        filters.environment.name,
        componentName,
        namespaceName,
        project,
        {
          resource: resourceName,
          startTime,
          endTime,
          step,
          type: metricType,
          releaseLine,
        },
      );
    },
    {
      enabled:
        enabled && scopeKnown && !!filters.environment && !!filters.timeRange,
    },
  );

  return {
    metrics: data ?? null,
    loading,
    isRefetching,
    error: error ? error.message || 'Failed to fetch metrics' : null,
    fetchMetrics: (_reset: boolean = false) => refetch(),
    refresh: refetch,
  };
}
