# OpenChoreo Backstage Plugins
[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2Fopenchoreo%2Fbackstage-plugins.svg?type=shield)](https://app.fossa.com/projects/git%2Bgithub.com%2Fopenchoreo%2Fbackstage-plugins?ref=badge_shield)


This repository contains Backstage plugins for integrating with [OpenChoreo](https://openchoreo.dev), providing a developer portal for cloud-native application management, deployment visualization, and observability.

## Features

- **Environment Management**: View and manage application environments and workloads
- **Cell Diagrams**: Visualize system architecture and component relationships
- **Runtime Logs**: Real-time log viewing and filtering capabilities
- **Build Integration**: Track builds and deployment pipelines
- **Scaffolding**: Templates for creating OpenChoreo projects and components
- **Catalog Integration**: Automatic discovery and management of OpenChoreo entities

## Prerequisites

### OpenChoreo Setup

Follow the setup [guide](https://openchoreo.dev/docs/getting-started/quick-start-guide/)

## Local Domain Configuration

To access the OpenChoreo services locally, you need to configure DNS resolution for `.localhost` domains.

### Setup (Required)

Add the following entries to your `/etc/hosts` file:

```bash
sudo nano /etc/hosts
```

Add these lines:

```
127.0.0.1       openchoreo.localhost
127.0.0.1       api.openchoreo.localhost
127.0.0.1       thunder.openchoreo.localhost
```

Save and exit. The changes take effect immediately.

### Why is this needed?

While browsers automatically resolve `.localhost` domains to `127.0.0.1`, Node.js and other tools use system DNS which doesn't have this built-in behavior for subdomains. The `/etc/hosts` entries ensure consistent resolution across all tools.

### Alternative Approaches

If you cannot modify `/etc/hosts`, you can:

- **Use IP directly**: Connect to `http://127.0.0.1` instead and set the `Host` header manually in your requests
- **DNS lookup override**: Implement custom DNS resolution in your Node.js code to intercept `.localhost` domains
- **Local DNS server**: Run `dnsmasq` or similar to handle `.localhost` wildcard resolution

However, the `/etc/hosts` approach is recommended for its simplicity and reliability.

## Development Setup

### Required Tools

- Node.js 24.15+ or 26.13+
- Yarn 4.18.0 (pinned in `.yarn/releases`; run `corepack enable`, after
  `npm install -g corepack` on Node 26)
- Docker

### 1. Install Dependencies

```bash
yarn install
```

### 2. Local Development Setup

If you're running OpenChoreo locally and want to connect Backstage (running at localhost:3000/7007) to it:

**Note:** The following steps are for the [single cluster setup](https://openchoreo.dev/docs/getting-started/try-it-out/on-your-environment/).

```bash
helm upgrade openchoreo-control-plane oci://cr.openchoreo.dev/openchoreo/helm-charts/openchoreo-control-plane \
  --version 0.0.0-latest-dev \
  --namespace openchoreo-control-plane \
  --reuse-values \
  --set-json 'backstage.auth.redirectUrls=["http://localhost:3000/api/auth/openchoreo-auth/handler/frame","http://localhost:7007/api/auth/openchoreo-auth/handler/frame","http://openchoreo.localhost:8080/api/auth/openchoreo-auth/handler/frame"]'
```

To develop observability plane features, port-forward the observer API:

```bash
kubectl patch clusterobservabilityplane default --type='merge' -p '{"spec":{"observerURL":"http://localhost:9097"}}'
```

```bash
kubectl port-forward -n openchoreo-observability-plane svc/observer 9097:8080
```

#### Receiving live catalog-sync events locally

When running Backstage locally with `yarn start`, the OpenChoreo event-forwarder still posts webhooks to the in-cluster Backstage Service by default. Your local backend on `localhost:7007` will not receive them, and the catalog falls back to the periodic full sync only.

To point the event-forwarder at your local Backstage:

```bash
helm upgrade openchoreo-control-plane oci://cr.openchoreo.dev/openchoreo/helm-charts/openchoreo-control-plane \
  --version 0.0.0-latest-dev \
  --namespace openchoreo-control-plane \
  --reuse-values \
  --set-json 'eventForwarder.config.webhooks.endpoints=[{"url":"http://host.docker.internal:7007/api/events/http/openchoreo"}]'

kubectl rollout restart deploy/event-forwarder -n openchoreo-control-plane
```

`host.docker.internal` resolves from inside the k3d node back to the host's loopback. To switch back to the in-cluster Backstage Service, repeat the command with `http://backstage:7007/api/events/http/openchoreo` as the URL.

```bash
# Copy the pre-configured local development template
cp app-config.local.yaml.example app-config.local.yaml

# Start Backstage
yarn start

# Access at http://localhost:3000
```

This is the **easiest way** to get started - all values are pre-configured to connect your local Backstage instance to the OpenChoreo services (\*.openchoreo.localhost).

#### What's in app-config.local.yaml?

The `app-config.local.yaml.example` file contains hardcoded values for:

- **Frontend URL:** `http://localhost:3000`
- **Backend URL:** `http://localhost:7007`
- **OpenChoreo API:** `http://api.openchoreo.localhost:8080/api/v1`
- **Thunder IDP:** `http://thunder.openchoreo.localhost:8080`
- **OAuth Credentials:** Pre-configured from helm values
  - Client ID: `openchoreo-backstage-client`
  - Client Secret: `backstage-portal-secret`

**Note:** `app-config.local.yaml` is gitignored and won't affect Docker builds or production deployments. The Docker build only uses `app-config.production.yaml`.

#### Optional: GitHub Integration

If you need GitHub integration for catalog/templates, add your personal access token to `app-config.local.yaml`:

```yaml
integrations:
  github:
    - host: github.com
      token: YOUR_GITHUB_TOKEN_HERE
```

### 3. Configuration Files

The application uses three configuration files:

| File                         | Purpose                                                   | Used When                                         |
| ---------------------------- | --------------------------------------------------------- | ------------------------------------------------- |
| `app-config.yaml`            | Base configuration with environment variable placeholders | Referenced by both local and Docker builds        |
| `app-config.local.yaml`      | Local development overrides (gitignored)                  | Local development with `yarn start`               |
| `app-config.production.yaml` | Production configuration                                  | Docker builds, k3d cluster, production Kubernetes |

**Configuration Loading Order:**

Backstage CLI automatically loads configs in this order (later files override earlier ones):

1. `app-config.yaml`
2. `app-config.local.yaml` (if it exists)

#### Advanced: Using Environment Variables

If you prefer to use environment variables instead of `app-config.local.yaml`, you can set these in your shell:

```bash
export BACKSTAGE_BASE_URL=http://localhost:3000
export BACKEND_SECRET=your-secret-key-here
export OPENCHOREO_API_URL=http://api.openchoreo.localhost:8080/api/v1
export THUNDER_BASE_URL=http://thunder.openchoreo.localhost:8080
# User sign-in client (OIDC — used by auth.providers.openchoreo-auth)
export OPENCHOREO_AUTH_CLIENT_ID=openchoreo-backstage-client
export OPENCHOREO_AUTH_CLIENT_SECRET=backstage-portal-secret
export OPENCHOREO_AUTH_AUTHORIZATION_URL=http://thunder.openchoreo.localhost:8080/oauth2/authorize
export OPENCHOREO_AUTH_TOKEN_URL=http://thunder.openchoreo.localhost:8080/oauth2/token
# Service client (client credentials — used by background tasks such as the Catalog Provider)
# Can be the same client as above in development, but should be a separate client in production
export OPENCHOREO_SERVICE_CLIENT_ID=openchoreo-backstage-client
export OPENCHOREO_SERVICE_CLIENT_SECRET=backstage-portal-secret
export GITHUB_TOKEN=your-github-token  # Optional
```

Then run: `yarn start`

**Note:** In production deployments (Kubernetes/Helm), environment variables are automatically injected by the Helm chart. See the [openchoreo/openchoreo repository](https://github.com/openchoreo/openchoreo) at `install/helm/openchoreo/templates/backstage/deployment.yaml` for details.

### 4. Start the Application

```bash
# Start both frontend and backend
yarn start

# Or start individual services
yarn build:backend  # Build backend first
yarn start          # Start full application
```

**Development Mode:** When using `yarn start`, two separate processes will start:

- **Frontend:** `http://localhost:3000` (webpack dev server) - Access the application here
- **Backend API:** `http://localhost:7007` (API endpoints only)

**Production Mode:** After building with `yarn build:all`, the backend will serve both the static frontend assets and API endpoints from `http://localhost:7007` (or your configured `BACKSTAGE_BASE_URL`).

**Note:** If you access `http://localhost:7007` directly in development mode (without building first), you'll see a 403 error because the `@backstage/plugin-app-backend` has no built frontend assets to serve. Always access `http://localhost:3000` during development.

For day-to-day development commands (test, lint, build, plugin development workflows) and the contribution workflow (changesets, releases), see [CONTRIBUTING.md](CONTRIBUTING.md).

## Available Plugins

- **`@openchoreo/backstage-plugin`** - Frontend UI components
- **`@openchoreo/backstage-plugin-backend`** - Backend API services
- **`@openchoreo/backstage-plugin-common`** - Shared types and API client
- **`@openchoreo/backstage-plugin-react`** - Shared React components and hooks
- **`@openchoreo/backstage-design-system`** - Design system primitives
- **`@openchoreo/backstage-plugin-catalog-backend-module`** - Catalog entity provider
- **`@openchoreo/backstage-plugin-scaffolder-backend-module`** - Scaffolder actions
- **`@openchoreo/backstage-portal-app`** - The complete portal frontend shell (`createPortalApp`)
- **`@openchoreo/backstage-portal-backend`** - The complete portal backend (`portalBackendFeatures`)
- **`@openchoreo/create-portal`** - CLI that scaffolds a custom portal on the two packages above

## Building a Custom Portal

To run your own OpenChoreo Portal — your plugins, pages, and branding on top
of the full OpenChoreo experience — scaffold one instead of forking this repo:

```bash
npx @openchoreo/create-portal
```

The result is a standard Backstage app pinned to one OpenChoreo release,
with a Dockerfile whose image drops into the OpenChoreo Helm chart in place of
the stock portal. See [`packages/create-portal`](packages/create-portal/README.md)
and [`packages/portal-app`](packages/portal-app/README.md) for details.

## Installation

The plugins are published to the public npm registry under the [`@openchoreo`](https://www.npmjs.com/org/openchoreo) scope. No registry configuration or authentication is required.

In your **app** workspace:

```bash
yarn workspace app add \
  @openchoreo/backstage-design-system \
  @openchoreo/backstage-plugin-common \
  @openchoreo/backstage-plugin-react \
  @openchoreo/backstage-plugin
```

In your **backend** workspace:

```bash
yarn workspace backend add \
  @openchoreo/backstage-plugin-backend \
  @openchoreo/backstage-plugin-catalog-backend-module
```

See the [installation guide](https://openchoreo.dev/docs/platform-engineer-guide/backstage-plugins/installing-into-existing-backstage/) for the full wiring, including the optional tab packs.

The backend packages also work under Backstage's backend feature discovery. Opting in takes two things — `backend.add(discoveryFeatureLoader)` in `packages/backend/src/index.ts`, **and** `backend.packages` in your config. The loader returns nothing at all when that config key is absent, so adding it alone is silently inert:

```yaml title="app-config.yaml"
backend:
  packages: all
  # Or restrict it explicitly:
  # packages:
  #   include:
  #     - '@openchoreo/backstage-plugin-backend'
  #     - '@openchoreo/backstage-plugin-catalog-backend-module'
```

Each package's default export carries everything that package contributes — for the catalog module that includes the `AnnotationStore` and `ImmediateCatalogService` factories that `@openchoreo/backstage-plugin-backend` depends on. Adding any of them explicitly as well is safe: an explicitly installed service factory takes precedence over one offered by a loader.

Two further notes if you turn discovery on. Discovery does not cover the root HTTP router, so the IDP token middleware still has to be wired by hand. And with `packages: all` you must drop or exclude `@backstage/plugin-permission-backend-module-allow-all-policy`, or the backend fails to start with `Policy already set` once the OpenChoreo policy is discovered alongside it.

Releases from `1.3.0` onward are published from CI using [npm trusted publishing](https://docs.npmjs.com/trusted-publishers) and carry a signed [provenance attestation](https://docs.npmjs.com/generating-provenance-statements) linking the tarball to the workflow run that built it.

To check a published version without installing anything:

```bash
npm view @openchoreo/backstage-plugin dist.attestations
```

To audit a whole dependency tree, `npm audit signatures` works in projects installed with npm (it reads an npm lockfile, so it does not apply to a Yarn Berry workspace).

Versions `1.1.0` through `1.2.x` were migrated from GitHub Packages and predate trusted publishing, so they have no attestation. Versions older than `1.1.0` were not migrated and remain available only from GitHub Packages.

### Wiring the plugins into your Backstage app

The plugins ship as [Backstage New Frontend System](https://backstage.io/docs/frontend-system/) features via their `/alpha` entry points. In `packages/app/src/App.tsx`:

```ts
import { createApp } from '@backstage/frontend-defaults';
import openchoreoPluginAlpha, {
  // Opt-in feature — see "Entity page chrome" below
  openChoreoEntityPageOverride,
} from '@openchoreo/backstage-plugin/alpha';
import openchoreoCiPluginAlpha from '@openchoreo/backstage-plugin-openchoreo-ci/alpha';
import openchoreoObservabilityPluginAlpha from '@openchoreo/backstage-plugin-openchoreo-observability/alpha';
import openchoreoWorkflowsPluginAlpha from '@openchoreo/backstage-plugin-openchoreo-workflows/alpha';

const app = createApp({
  features: [
    openchoreoPluginAlpha,
    openchoreoCiPluginAlpha,
    openchoreoObservabilityPluginAlpha,
    openchoreoWorkflowsPluginAlpha,
    // Opt-in: applies the OpenChoreo compact header + styled tab bar to
    // every entity page. Omit if you prefer vanilla Backstage chrome —
    // tabs, cards, and per-kind Overview layouts still work either way.
    openChoreoEntityPageOverride,
  ],
});
```

[Feature discovery](https://backstage.io/docs/frontend-system/building-apps/installing-plugins) — `app.packages: all`, the default in new apps — works too: adding the package as a dependency is enough. The `/alpha` default export is a feature loader carrying both the plugin and the `openChoreoAppModule` it depends on, so discovery cannot pick up one without the other. Add `openChoreoEntityGroupsModule` explicitly if you want OpenChoreo's canonical entity tab order.

If you want the entire OpenChoreo portal (custom pages, sign-in, catalog view, everything), install `@openchoreo/backstage-portal-app` instead — that package composes all of the above plus a lot more. Its `/alpha` default export is a feature loader too, so with discovery on, the dependency is the whole installation:

```yaml
app:
  packages: all
```

Or call it directly, if you would rather not configure anything:

```ts
import { createPortalApp } from '@openchoreo/backstage-portal-app';
export default createPortalApp().createRoot();
```

### What you get automatically

Installing `@openchoreo/backstage-plugin` (and the sibling plugins for CI / observability / workflows) contributes the following via NFS blueprints, consumed by upstream's canonical `page:catalog/entity`:

- **Tabs** (`EntityContentBlueprint`) — Definition (~21 OC-owned kinds), Deploy (component / resource), Build (component), Cell Diagram (system), Logs / Events / Metrics / Alerts / Wirelogs (component), Logs / Traces / Incidents / RCA Reports / Cost Analysis (system), Runs (workflow)
- **Cards** (`EntityCardBlueprint`) — 28 kind-scoped cards feeding the Overview tab (DeploymentStatusCard for component, EnvironmentStatusSummaryCard for environment, and so on)
- **Per-kind Overview layouts** (`EntityContentLayoutBlueprint`) — 18 bespoke grids that arrange the cards in the same positions as the portal. Component, System (Project), Domain (Namespace), managed Resource, Environment, Dataplane / ClusterDataplane, WorkflowPlane / Cluster, ObservabilityPlane / Cluster, DeploymentPipeline, and every Type / Workflow family kind get a bespoke layout; upstream kinds (User, Group, API, vanilla Resource) fall back to Backstage's default 2-column info/content grid
- **Context menu items** (`EntityContextMenuItemBlueprint`) — permission-gated "Delete" and "Edit annotations" entries in the entity's `...` menu
- **The `OpenChoreoAboutCard` + `ContainedCatalogGraphCard`** components, exposed as regular React exports for direct use if you compose your own layouts
- **Themes** (`ThemeBlueprint`) — the OpenChoreo light and dark themes, added to your theme picker alongside your own (see below)

### Themes and branding

`@openchoreo/backstage-plugin` registers two themes, `openchoreo-light` and `openchoreo-dark`. They appear in Settings next to whatever themes your app already has, and the OpenChoreo cards and tabs are designed against their palette — under the stock Backstage themes some surfaces lose contrast, and dark mode paints the page background grey.

To make one of them the only choice, switch the upstream pair off:

```yaml
app:
  extensions:
    - theme:app/light: false
    - theme:app/dark: false
```

To keep your own themes and drop ours, do the inverse with `theme:app/openchoreo-light` and `theme:app/openchoreo-dark`.

A brand accent recolors the primary palette, links, selection, header gradients, and graph accents in whichever of the two themes is active:

```yaml
app:
  branding:
    theme:
      light:
        primaryColor: '#0d9488'
      dark:
        primaryColor: '#2dd4bf'
```

Hex with a leading `#`, or fully-opaque comma-separated `rgb()`/`rgba()`/`hsl()`/`hsla()`. Named colors, space-separated CSS4 syntax, and alpha below 1 are ignored with a console warning, which leaves the stock palette in place. Parts of the accent render as text, so prefer at least 4.5:1 against the page background; lower-contrast values log a warning.

The sibling keys `app.branding.name`, `iconLogo`, and `fullLogo` only drive the OpenChoreo portal's sidebar and sign-in card. They do nothing in an app with its own shell.

### Entity page chrome

The OpenChoreo portal uses a bespoke compact header + styled tab bar (`OpenChoreoEntityLayout`). This isn't the default — you opt in by adding `openChoreoEntityPageOverride` to your `features` array (see the snippet above). Without it, entity pages render inside upstream's canonical `<EntityLayout>` — same tabs, same Overview grids, different framing.

### Tab ordering and grouping

For adopters using upstream chrome, tab order comes from `app.pages.entity.config`. Our recommended defaults:

```yaml
app:
  pages:
    entity:
      config:
        defaultContentOrder: natural
        groups:
          - overview: { title: Overview }
          - definition: { title: Definition }
          - deployment: { title: Deployment, contentOrder: natural }
          - runtime: { title: Runtime, contentOrder: natural }
          - analysis: { title: Analysis, contentOrder: natural }
          - external: { title: External }
```

Each of our `EntityContentBlueprint`s declares a `group` matching one of these ids — Build / Deploy / Cell Diagram / Runs go into `deployment`, Logs / Events / Metrics / Alerts / Wirelogs into `runtime`, Traces / Incidents / RCA / Cost into `analysis`, and Definition gets its own group.

Note: `openChoreoEntityPageOverride` renders its own tab bar (via `OpenChoreoEntityLayout`) and doesn't read `groups` — the config block above only affects vanilla-chrome adopters.

### Disabling or overriding individual pieces

Everything the plugins contribute is a Backstage NFS extension, disable-able and override-able via app-config:

```yaml
app:
  extensions:
    # Turn off the OpenChoreo Component Overview layout and fall back to
    # the upstream default 2-column info/content grid
    - entity-content-layout:openchoreo/component-overview: false
    # Hide the Wirelogs tab in your deployment
    - entity-content:openchoreo-observability/wirelogs: false
    # Move the Build tab into your own custom group
    - entity-content:openchoreo-ci/workflows:
        config:
          group: engineering
```

Or ship your own `EntityContentLayoutBlueprint` with a tighter filter — first-matching-layout wins, so a narrower filter beats ours.

### Community CI tabs

Component pages that carry Jenkins / GitHub Actions / GitLab annotations will render an extra tab per platform — those come from the upstream community plugins, not from OpenChoreo. Register them in your `features` array if you want the tabs:

```ts
import { createApp } from '@backstage/frontend-defaults';
import techdocsPluginAlpha from '@backstage/plugin-techdocs/alpha';
import jenkinsPluginAlpha from '@backstage-community/plugin-jenkins/alpha';
import githubActionsPluginAlpha from '@backstage-community/plugin-github-actions/alpha';
import gitlabPluginAlpha from '@immobiliarelabs/backstage-plugin-gitlab/alpha';

const app = createApp({
  features: [
    // ...openchoreo plugins...
    techdocsPluginAlpha,
    jenkinsPluginAlpha,
    githubActionsPluginAlpha,
    gitlabPluginAlpha,
  ],
});
```

## Feature Flags

OpenChoreo includes configurable feature flags that allow you to enable or disable major functionality without code changes.

### Available Feature Flags

| Feature           | Environment Variable                        | Description                                                                                                               |
| ----------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Workflows**     | `OPENCHOREO_FEATURES_WORKFLOWS_ENABLED`     | Workflow plane / CI pipeline features. When disabled, hides Workflows tab and WorkflowsOverviewCard from component pages. |
| **Observability** | `OPENCHOREO_FEATURES_OBSERVABILITY_ENABLED` | Metrics, Traces, and Runtime Logs. When disabled, hides these tabs and RuntimeHealthCard from component pages.            |
| **Auth**          | `OPENCHOREO_FEATURES_AUTH_ENABLED`          | OAuth authentication. When disabled, users are automatically logged in as guests (demo/development mode).                 |
| **Authz**         | `OPENCHOREO_FEATURES_AUTHZ_ENABLED`         | Authorization / Access Control. When disabled, hides Access Control sidebar and pages.                                    |

### Configuration

**Local Development (`app-config.local.yaml`):**

```yaml
openchoreo:
  features:
    workflows:
      enabled: true
    observability:
      enabled: true
    auth:
      enabled: false # Use guest mode for local development
    authz:
      enabled: true
```

**Production (Environment Variables):**

The Helm chart automatically injects these environment variables. You can configure them via Helm values:

```yaml
backstage:
  features:
    workflowsEnabled: true
    observabilityEnabled: true
    authEnabled: true
    authzEnabled: true
```

### Behavior When Features Are Disabled

When a feature is disabled:

- **Tabs remain visible** but show an informative empty state explaining that the feature is disabled
- **Overview cards** for the feature are hidden from the Overview tab
- This approach ensures consistent navigation while clearly communicating feature availability

### Auth Security Flags (derived)

Guest mode requires two Backstage settings that are unsafe outside of demos:
`backend.auth.dangerouslyDisableDefaultAuthPolicy` (serves the backend API
without credentials) and `auth.providers.guest.dangerouslyAllowOutsideDevelopment`
(allows guest sign-in in production builds). They are **not** hardcoded;
`packages/backend/src/index.ts` derives them from the auth feature flag before
config loads:

| Environment Variable                                    | Value when `OPENCHOREO_FEATURES_AUTH_ENABLED=false` | Any other case                       |
| ------------------------------------------------------- | --------------------------------------------------- | ------------------------------------ |
| `BACKSTAGE_DANGEROUSLY_DISABLE_DEFAULT_AUTH_POLICY`     | `true`                                              | unset — default auth policy enforced |
| `BACKSTAGE_GUEST_DANGEROUSLY_ALLOW_OUTSIDE_DEVELOPMENT` | `true`                                              | unset — guest sign-in refused (403)  |

Setting either variable explicitly overrides the derived value (fail-secure:
when in doubt, leave both unset). With auth enabled, anonymous API requests
receive `401` and guest sign-in `403`.

## Catalog Sync

OpenChoreo entities are synced to the Backstage catalog through two mechanisms:

- **Event-driven sync**: The OpenChoreo event-forwarder watches Kubernetes resources in the control plane and posts change notifications to Backstage's events HTTP topic (`/api/events/http/openchoreo`). Backstage applies a delta update to the catalog within seconds.
- **Periodic full sync**: A scheduled task re-fetches all OpenChoreo state and applies a full update. This catches anything missed by the event path.

Both are enabled by default. If the event-driven sync is disabled, the periodic full sync becomes the only sync mechanism.

### Configuration

| Setting                         | Environment Variable                | Default | Description                                                                                                                         |
| ------------------------------- | ----------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `openchoreo.events.enabled`     | `OPENCHOREO_EVENTS_ENABLED`         | `true`  | Enables event-driven catalog sync. When `false`, the entity provider runs in poll-only mode. Should match `eventForwarder.enabled`. |
| `openchoreo.schedule.frequency` | `OPENCHOREO_CATALOG_SYNC_FREQUENCY` | `300`   | Seconds between periodic full syncs. Lower the value when `eventForwarder.enabled` is `false`.                                      |

The events HTTP topic is registered in `app-config.yaml` (`events.http.topics: [openchoreo]`). When running Backstage locally, see [Receiving live catalog-sync events locally](#receiving-live-catalog-sync-events-locally) for pointing the event-forwarder at your local backend.

**Production (Helm):**

The Helm chart automatically injects these environment variables. You can configure them via Helm values:

```yaml
backstage:
  catalogSync:
    frequency: 300
  events:
    enabled: true
eventForwarder:
  enabled: true
```

## Observability

### Configuration

| Setting                                                  | Environment Variable                                       | Default | Description                                                                                                                                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `openchoreo.observability.wirelogs.streamTimeoutSeconds` | `OPENCHOREO_OBSERVABILITY_WIRELOGS_STREAM_TIMEOUT_SECONDS` | `900`   | Hard cap (seconds) on a single wirelogs SSE stream before the backend ends it. The UI shows soft warnings at ~1/3 and ~2/3 of this value and a toast when the server stops it. Defaults to 15 minutes. |

**Production (Helm):**

The Helm chart injects the wirelogs environment variable. You can configure it via Helm values:

```yaml
backstage:
  observability:
    wirelogs:
      streamTimeoutSeconds: 900
```

## External CI Platform Integration

OpenChoreo includes built-in support for viewing CI build status from external platforms directly in Backstage.

### Supported Platforms

| Platform           | Required Annotation                                  | Environment Variables                                     |
| ------------------ | ---------------------------------------------------- | --------------------------------------------------------- |
| **Jenkins**        | `jenkins.io/job-full-name`                           | `JENKINS_BASE_URL`, `JENKINS_USERNAME`, `JENKINS_API_KEY` |
| **GitHub Actions** | `github.com/project-slug`                            | `GITHUB_TOKEN`                                            |
| **GitLab CI**      | `gitlab.com/project-slug` or `gitlab.com/project-id` | `GITLAB_HOST`, `GITLAB_TOKEN`                             |

### How It Works

External CI plugins work differently based on the platform:

- **Jenkins**: Backend plugin is always enabled and handles missing config gracefully (API calls fail, not startup)
- **GitHub Actions**: Uses the GitHub integration token from `integrations.github` - no separate backend plugin needed
- **GitLab**: Backend plugin requires `integrations.gitlab` config at startup. The plugin is **commented out by default** - you must uncomment it in `packages/backend/src/index.ts` after adding GitLab config.

The UI components (tabs and status cards) appear when the entity has the required CI annotation.

### Configuration

#### Local Development (`app-config.local.yaml`)

```yaml
# Jenkins Configuration
jenkins:
  baseUrl: http://jenkins.example.com
  username: admin
  apiKey: YOUR_JENKINS_API_KEY

# GitHub Integration (used by GitHub Actions and scaffolder)
integrations:
  github:
    - host: github.com
      token: YOUR_GITHUB_TOKEN

  # GitLab Integration (required for GitLab CI)
  gitlab:
    - host: gitlab.com
      token: YOUR_GITLAB_TOKEN
```

> **Note for GitLab**: Unlike Jenkins, the GitLab backend plugin requires configuration at startup.
> After adding GitLab config to `app-config.local.yaml`, you must also uncomment the GitLab backend
> plugin in `packages/backend/src/index.ts`:
>
> ```typescript
> backend.add(import('@immobiliarelabs/backstage-plugin-gitlab-backend'));
> ```

#### Production (Helm Chart)

For Kubernetes deployments, configure CI integrations via Helm values:

```yaml
backstage:
  externalCI:
    jenkins:
      enabled: true
      baseUrl: 'https://jenkins.example.com'
      username: 'admin'
      apiKey: 'your-jenkins-api-key'
    github:
      enabled: true
      token: 'ghp_xxxxxxxxxxxx'
    gitlab:
      enabled: true
      host: 'gitlab.com'
      token: 'glpat-xxxxxxxxxxxx'
```

The Helm chart will:

- Inject environment variables when `enabled: true`
- Store sensitive values (apiKey, token) in Kubernetes secrets
- Skip injection when `enabled: false` (default)

### Adding CI Annotations

Once configured, add annotations to your components:

1. Navigate to the component in Backstage
2. Click the context menu (**...**) and select **Edit Annotations**
3. Add the appropriate CI annotation for your platform
4. Click **Save**

When annotations are present, you'll see:

- **Status cards** on the component Overview page (replaces the Workflows card when external CI is configured)
- **Dedicated tabs** (Jenkins, GitHub Actions, or GitLab) with full build history

For detailed setup instructions, see the [External CI Integration Guide](https://openchoreo.dev/docs/platform-engineer-guide/workflows/external-ci/).

## Contributing

Development workflow, changeset conventions, and the release process are documented in [CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

- Check individual plugin README files in `plugins/` directory
- Visit [Backstage documentation](https://backstage.io/docs) for general Backstage guidance


## License
[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2Fopenchoreo%2Fbackstage-plugins.svg?type=large)](https://app.fossa.com/projects/git%2Bgithub.com%2Fopenchoreo%2Fbackstage-plugins?ref=badge_large)