import AssignmentIcon from '@material-ui/icons/Assignment';
import MonetizationOnIcon from '@material-ui/icons/MonetizationOn';
import SpeedIcon from '@material-ui/icons/Speed';
import {
  ApiBlueprint,
  createExtensionInput,
  createFrontendPlugin,
  discoveryApiRef,
  PageBlueprint,
  PluginWrapperBlueprint,
  SubPageBlueprint,
} from '@backstage/frontend-plugin-api';
import {
  EntityCardBlueprint,
  EntityContentBlueprint,
} from '@backstage/plugin-catalog-react/alpha';
import {
  FeatureGate,
  FeatureGatedContent,
  openChoreoFetchApiRef,
} from '@openchoreo/backstage-plugin-react';
import {
  CHOREO_ANNOTATIONS,
  isOpenChoreoManagedOfKind,
} from '@openchoreo/backstage-plugin-common';

import {
  auditLogsRouteRef,
  deliveryInsightsRouteRef,
  platformLogsRouteRef,
  rootRouteRef,
} from './routes';
import {
  observabilityApiRef,
  ObservabilityClient,
} from './api/ObservabilityApi';
import { rcaAgentApiRef, RCAAgentClient } from './api/RCAAgentApi';
import { finopsAgentApiRef, FinOpsAgentClient } from './api/FinOpsAgentApi';
import {
  DefaultLogRowActionRendererApi,
  logRowActionRendererApiRef,
} from './api/LogRowActionRendererApi';
import { LogRowActionBlueprint } from './alpha/LogRowActionBlueprint';

export { LogRowActionBlueprint } from './alpha/LogRowActionBlueprint';
export {
  logRowActionRendererApiRef,
  type LogRowActionRendererApi,
} from './api/LogRowActionRendererApi';

const observabilityApi = ApiBlueprint.make({
  name: 'observability',
  params: defineParams =>
    defineParams({
      api: observabilityApiRef,
      deps: { discoveryApi: discoveryApiRef, fetchApi: openChoreoFetchApiRef },
      factory: ({ discoveryApi, fetchApi }) =>
        new ObservabilityClient({ discoveryApi, fetchApi }),
    }),
});

// Wraps this plugin's own extensions in the TanStack Query provider (see the
// openchoreo plugin's alpha for the full rationale). Shares the one `queryClient`
// singleton across all OpenChoreo plugins.
const queryProvider = PluginWrapperBlueprint.make({
  name: 'query-provider',
  params: defineParams =>
    defineParams({
      loader: async () => {
        const { OpenChoreoQueryProvider } = await import(
          '@openchoreo/backstage-plugin-react'
        );
        return { component: OpenChoreoQueryProvider };
      },
    }),
});

const rcaAgentApi = ApiBlueprint.make({
  name: 'rca-agent',
  params: defineParams =>
    defineParams({
      api: rcaAgentApiRef,
      deps: { discoveryApi: discoveryApiRef, fetchApi: openChoreoFetchApiRef },
      factory: ({ discoveryApi, fetchApi }) =>
        new RCAAgentClient({ discoveryApi, fetchApi }),
    }),
});

const finopsAgentApi = ApiBlueprint.make({
  name: 'finops-agent',
  params: defineParams =>
    defineParams({
      api: finopsAgentApiRef,
      deps: { discoveryApi: discoveryApiRef, fetchApi: openChoreoFetchApiRef },
      factory: ({ discoveryApi, fetchApi }) =>
        new FinOpsAgentClient({ discoveryApi, fetchApi }),
    }),
});

/**
 * Registry API for host-injected log-row action renderers. Collects every
 * `LogRowActionBlueprint` extension contributed by the host (or any other
 * plugin) and exposes the first renderer via `useApi(logRowActionRendererApiRef)`.
 *
 * Mirrors upstream's `formDecoratorsApi` (plugin-scaffolder) — see
 * `node_modules/@backstage/plugin-scaffolder/dist/alpha/api/FormDecoratorsApi.esm.js`.
 */
const logRowActionRendererApi = ApiBlueprint.makeWithOverrides({
  name: 'log-row-action-renderer',
  inputs: {
    renderers: createExtensionInput([LogRowActionBlueprint.dataRefs.renderer]),
  },
  factory(originalFactory, { inputs }) {
    const renderers = inputs.renderers.map(e =>
      e.get(LogRowActionBlueprint.dataRefs.renderer),
    );
    return originalFactory(defineParams =>
      defineParams({
        api: logRowActionRendererApiRef,
        deps: {},
        factory: () => DefaultLogRowActionRendererApi.create({ renderers }),
      }),
    );
  },
});

/**
 * Component-page entity tabs (kind:component). Each tab loads its page
 * component lazily and wraps it in `FeatureGatedContent feature="observability"`
 * so the tab is in-tree (so routing stays valid) but renders an
 * empty-state when the host has observability disabled.
 *
 * Logs, Events and Metrics also show on Resource pages (kind:resource), scoped
 * to the Resource.
 *
 * The runtime-logs tab does NOT pass a `renderRowAction` prop — the page
 * component reads the host-registered renderer through
 * `useApiHolder().get(logRowActionRendererApiRef)` (see Step 1).
 */
const runtimeLogsEntityContent = EntityContentBlueprint.make({
  name: 'runtime-logs',
  params: {
    path: '/runtime-logs',
    title: 'Logs',
    group: 'logs',
    filter: isOpenChoreoManagedOfKind('component', 'resource'),
    loader: () =>
      import('./components/RuntimeLogs/ObservabilityRuntimeLogsPage').then(
        m => (
          <FeatureGatedContent feature="observability">
            <m.ObservabilityRuntimeLogsPage />
          </FeatureGatedContent>
        ),
      ),
  },
});

const runtimeEventsEntityContent = EntityContentBlueprint.make({
  name: 'runtime-events',
  params: {
    path: '/runtime-events',
    title: 'Events',
    group: 'events',
    filter: isOpenChoreoManagedOfKind('component', 'resource'),
    loader: () =>
      import('./components/RuntimeEvents/ObservabilityRuntimeEventsPage').then(
        m => (
          <FeatureGatedContent feature="observability">
            <m.ObservabilityRuntimeEventsPage />
          </FeatureGatedContent>
        ),
      ),
  },
});

const metricsEntityContent = EntityContentBlueprint.make({
  name: 'metrics',
  params: {
    path: '/metrics',
    title: 'Metrics',
    group: 'metrics',
    filter: isOpenChoreoManagedOfKind('component', 'resource'),
    loader: () =>
      import('./components/Metrics/ObservabilityMetricsPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.ObservabilityMetricsPage />
        </FeatureGatedContent>
      )),
  },
});

const alertsEntityContent = EntityContentBlueprint.make({
  name: 'alerts',
  params: {
    path: '/alerts',
    title: 'Alerts',
    group: 'alerts',
    filter: isOpenChoreoManagedOfKind('component'),
    loader: () =>
      import('./components/Alerts/ObservabilityAlertsPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.ObservabilityAlertsPage />
        </FeatureGatedContent>
      )),
  },
});

const wirelogsEntityContent = EntityContentBlueprint.make({
  name: 'wirelogs',
  params: {
    path: '/wirelogs',
    title: 'Wirelogs',
    group: 'wirelogs',
    filter: isOpenChoreoManagedOfKind('component'),
    loader: () =>
      import('./components/Wirelogs/ObservabilityWirelogsPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.ObservabilityWirelogsPage />
        </FeatureGatedContent>
      )),
  },
});

/**
 * System-page (Project) entity tabs (kind:system). Same gating pattern
 * as component-page tabs: lazy load + observability feature gate. The
 * `/logs` tab uses `ObservabilityProjectRuntimeLogsPage` rather than the
 * component-scoped runtime-logs page.
 */
const projectRuntimeLogsEntityContent = EntityContentBlueprint.make({
  name: 'project-runtime-logs',
  params: {
    path: '/logs',
    title: 'Logs',
    group: 'logs',
    filter: isOpenChoreoManagedOfKind('system'),
    loader: () =>
      import(
        './components/RuntimeLogs/ObservabilityProjectRuntimeLogsPage'
      ).then(m => (
        <FeatureGatedContent feature="observability">
          <m.ObservabilityProjectRuntimeLogsPage />
        </FeatureGatedContent>
      )),
  },
});

const projectMetricsEntityContent = EntityContentBlueprint.make({
  name: 'project-metrics',
  params: {
    path: '/metrics',
    title: 'Metrics',
    group: 'runtime',
    filter: isOpenChoreoManagedOfKind('system'),
    loader: () =>
      import('./components/Metrics/ObservabilityProjectMetricsPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.ObservabilityProjectMetricsPage />
        </FeatureGatedContent>
      )),
  },
});

const tracesEntityContent = EntityContentBlueprint.make({
  name: 'traces',
  params: {
    path: '/traces',
    title: 'Traces',
    group: 'traces',
    filter: isOpenChoreoManagedOfKind('system'),
    loader: () =>
      import('./components/Traces/ObservabilityTracesPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.ObservabilityTracesPage />
        </FeatureGatedContent>
      )),
  },
});

const projectIncidentsEntityContent = EntityContentBlueprint.make({
  name: 'project-incidents',
  params: {
    path: '/incidents',
    title: 'Incidents',
    group: 'incidents',
    filter: isOpenChoreoManagedOfKind('system'),
    loader: () =>
      import('./components/Incidents/ObservabilityProjectIncidentsPage').then(
        m => (
          <FeatureGatedContent feature="observability">
            <m.ObservabilityProjectIncidentsPage />
          </FeatureGatedContent>
        ),
      ),
  },
});

const rcaReportsEntityContent = EntityContentBlueprint.make({
  name: 'rca-reports',
  params: {
    path: '/rca-reports',
    title: 'RCA Reports',
    group: 'rca-reports',
    filter: isOpenChoreoManagedOfKind('system'),
    loader: () =>
      import('./components/RCA/RCAPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.RCAPage />
        </FeatureGatedContent>
      )),
  },
});

const projectCostAnalysisEntityContent = EntityContentBlueprint.make({
  name: 'project-cost-analysis',
  params: {
    path: '/cost-analysis',
    title: 'Cost Analysis',
    group: 'cost-analysis',
    filter: isOpenChoreoManagedOfKind('system'),
    loader: () =>
      import('./components/CostAnalysis/CostAnalysisPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.CostAnalysisPage />
        </FeatureGatedContent>
      )),
  },
});

/**
 * Cost Insights summary card, shown on the Component and Project (System)
 * overview pages. Filtered to entities carrying the openchoreo namespace
 * annotation (the scope the card resolves cost by) and gated on the
 * observability and `costInsights` features, so it vanishes when the host has
 * either disabled.
 */
const costInsightsSummaryCard = EntityCardBlueprint.make({
  name: 'cost-insights-summary',
  params: {
    // Small summary tile — renders in the right-rail info column of any
    // layout that uses `DefaultEntityContentLayout` or our
    // `ForeignCardsSection` (base plugin's Component / System layouts).
    type: 'info',
    filter: entity =>
      isOpenChoreoManagedOfKind('component', 'system')(entity) &&
      Boolean(entity.metadata.annotations?.[CHOREO_ANNOTATIONS.NAMESPACE]),
    loader: () =>
      import('./components/CostInsights/CostInsightsSummaryCard').then(m => (
        <FeatureGate feature="observability">
          <FeatureGate feature="costInsights">
            <m.CostInsightsSummaryCard />
          </FeatureGate>
        </FeatureGate>
      )),
  },
});

/**
 * The audit trail, as a top-level page: it spans every namespace and is gated
 * at cluster scope, so there is no entity to hang it off. Ships title + icon so
 * adopters auto-get a sidebar entry via DefaultNavContent.
 */
const auditLogsPage = PageBlueprint.make({
  name: 'audit-logs',
  params: {
    path: '/audit-logs',
    routeRef: auditLogsRouteRef,
    title: 'Audit Logs',
    icon: <AssignmentIcon />,
    // Page renders its own <Page><Header>; suppress outer PageLayout header.
    noHeader: true,
    loader: () =>
      import('./components/AuditLogs/AuditLogsPage').then(m => (
        <FeatureGatedContent feature="observability">
          <m.AuditLogsPage />
        </FeatureGatedContent>
      )),
  },
});

// Ships title + icon so adopters auto-get a sidebar entry via DefaultNavContent.
const costInsightsPage = PageBlueprint.make({
  name: 'cost-insights',
  params: {
    path: '/cost-insights',
    routeRef: rootRouteRef,
    title: 'Cost Insights',
    icon: <MonetizationOnIcon />,
    // Page renders its own <Page><Header>; suppress outer PageLayout header.
    noHeader: true,
    loader: () =>
      import('./components/CostInsights/CostInsightsPage').then(m => (
        <m.CostInsightsPage />
      )),
  },
});

// Ships title + icon so adopters auto-get a sidebar entry via DefaultNavContent,
// the same as cost insights above. The portal app curates its own sidebar and
// takes this by id -- see PortalNavContent.
//
// The route stays in-tree whatever the flag says, so routing stays valid and a
// link to it never breaks; the page itself renders the disabled empty state when
// the feature is off, the same way the observability-gated tabs above do. A
// preview that only hid its menu entry would still serve the page to anyone
// holding the URL.
const deliveryInsightsPage = PageBlueprint.make({
  name: 'delivery-insights',
  params: {
    path: '/delivery-insights',
    routeRef: deliveryInsightsRouteRef,
    title: 'Delivery Insights',
    icon: <SpeedIcon />,
    // Page renders its own <Page><Header>; suppress outer PageLayout header.
    noHeader: true,
    loader: () =>
      import('./components/DeliveryInsights/DeliveryInsightsPage').then(m => (
        <FeatureGatedContent feature="deliveryInsights">
          <m.DeliveryInsightsPage />
        </FeatureGatedContent>
      )),
  },
});

/**
 * Logs tab of the Platform section.
 *
 * Attached by extension id to the page the platform-engineer-core plugin owns, so
 * this plugin needs no dependency on that one — the coupling stays the string it
 * already was, now an extension id rather than a URL path. If that plugin is absent
 * the extension is simply orphaned and never renders, and no Logs tab appears.
 *
 * The absolute URL is unchanged: `/platform-overview` + `logs`. Sub-pages never
 * produce a sidebar entry, so the old "omit title/icon to stay out of the nav" trick
 * is no longer needed — and `title` is what labels the tab.
 */
const platformLogsTab = SubPageBlueprint.make({
  name: 'platform-logs',
  attachTo: {
    id: 'page:platform-engineer-core/platform-overview',
    input: 'pages',
  },
  params: {
    path: 'logs',
    title: 'Logs',
    routeRef: platformLogsRouteRef,
    loader: () =>
      import('./components/PlatformLogs/PlatformLogsTabPage').then(m => (
        <m.PlatformLogsTabPage />
      )),
  },
});

export default createFrontendPlugin({
  pluginId: 'openchoreo-observability',
  routes: { root: rootRouteRef, auditLogs: auditLogsRouteRef },
  extensions: [
    observabilityApi,
    queryProvider,
    rcaAgentApi,
    finopsAgentApi,
    logRowActionRendererApi,
    costInsightsPage,
    deliveryInsightsPage,
    platformLogsTab,
    auditLogsPage,
    runtimeLogsEntityContent,
    runtimeEventsEntityContent,
    metricsEntityContent,
    alertsEntityContent,
    wirelogsEntityContent,
    projectRuntimeLogsEntityContent,
    projectMetricsEntityContent,
    tracesEntityContent,
    projectIncidentsEntityContent,
    rcaReportsEntityContent,
    projectCostAnalysisEntityContent,
    costInsightsSummaryCard,
  ],
});
