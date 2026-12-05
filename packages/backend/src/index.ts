/*
 * Hi!
 *
 * Note that this is an EXAMPLE Backstage backend. Please check the README.
 *
 * Happy hacking!
 */

import { createBackend } from '@backstage/backend-defaults';
import {
  coreServices,
  createBackendFeatureLoader,
} from '@backstage/backend-plugin-api';
import { portalBackendFeatures } from '@openchoreo/backstage-portal-backend';
import { openchoreoTokenAuthModule } from './openchoreoTokenProvider';

// Guest mode: when OpenChoreo auth is explicitly disabled, the portal has no
// IDP and needs guest sign-in plus an open default auth policy. These feed the
// ${...} substitutions in app-config.yaml / app-config.production.yaml; any
// other value (including unset) leaves them undefined so Backstage's secure
// defaults apply. Explicitly set env vars are never overridden (??=).
if (process.env.OPENCHOREO_FEATURES_AUTH_ENABLED === 'false') {
  process.env.BACKSTAGE_DANGEROUSLY_DISABLE_DEFAULT_AUTH_POLICY ??= 'true';
  process.env.BACKSTAGE_GUEST_DANGEROUSLY_ALLOW_OUTSIDE_DEVELOPMENT ??= 'true';
}

const backend = createBackend();

// The full portal backend composition: the root HTTP router with the IDP
// token header middleware, Backstage core plugins, the Jenkins CI
// integration, and all OpenChoreo backend plugins, modules, and service
// factories.
backend.add(portalBackendFeatures);
backend.add(openchoreoTokenAuthModule);

// External CI Platform Integrations
// GitLab: Requires integrations.gitlab config at startup. Uncomment after configuring in app-config.local.yaml
// For production, config is in app-config.production.yaml with Helm-injected env vars
// backend.add(import('@immobiliarelabs/backstage-plugin-gitlab-backend'));

// portal-template:strip-start
// Portal Assistant backend — forwards Portal Assistant frontend traffic to the
// portal-assistant service in the OpenChoreo control plane. Plugin
// self-disables when openchoreo.portalAssistantUrl is not set.
// (Private package — deliberately not part of the published portal bundle;
// the strip markers let the create-portal template generator drop this block.)
backend.add(
  import('@openchoreo/backstage-plugin-openchoreo-portal-assistant-backend'),
);
// portal-template:strip-end

// Tech Insights scorecards (not part of the published portal bundle), behind
// techInsights.scorecards.enabled, the key the scorecards frontend reads, with
// the same default so the page and its backend are never out of step. Turned
// off, nothing is installed, so no fact collector runs and no check route is
// served; the stored checks and facts stay in the database. The jsonfc module
// is deliberately not added: dynamic-checks calls setFactCheckerFactory
// itself, and that extension point keeps only the last factory registered.
backend.add(
  createBackendFeatureLoader({
    deps: { config: coreServices.rootConfig },
    *loader({ config }) {
      if (
        !(config.getOptionalBoolean('techInsights.scorecards.enabled') ?? true)
      ) {
        return;
      }
      yield import('@backstage-community/plugin-tech-insights-backend');
      yield import(
        '@openchoreo/backstage-plugin-tech-insights-backend-module-github'
      );
      yield import(
        '@openchoreo/backstage-plugin-tech-insights-backend-module-openchoreo'
      );
      yield import(
        '@openchoreo/backstage-plugin-tech-insights-backend-module-dynamic-checks'
      );
      // Serves the check authoring actions (tech-insights.list-checks and so
      // on) as MCP tools at /api/mcp-actions/v1/check-authoring. See
      // mcpActions in app-config.
      yield import('@backstage/plugin-mcp-actions-backend');
    },
  }),
);

backend.start();
