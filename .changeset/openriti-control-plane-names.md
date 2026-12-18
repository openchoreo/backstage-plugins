---
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-auth-backend-module-openchoreo-auth': minor
'@openchoreo/backstage-plugin-backend': minor
'@openchoreo/backstage-plugin-catalog-backend-module': minor
'@openchoreo/backstage-plugin-common': minor
'@openchoreo/backstage-plugin-openchoreo-ci': minor
'@openchoreo/backstage-plugin-openchoreo-ci-backend': minor
'@openchoreo/backstage-plugin-openchoreo-observability': minor
'@openchoreo/backstage-plugin-openchoreo-observability-backend': minor
'@openchoreo/backstage-plugin-openchoreo-workflows': minor
'@openchoreo/backstage-plugin-openchoreo-workflows-backend': minor
'@openchoreo/backstage-plugin-permission-backend-module-openchoreo-policy': minor
'@openchoreo/backstage-plugin-platform-engineer-core': minor
'@openchoreo/backstage-plugin-platform-engineer-core-backend': minor
'@openchoreo/backstage-plugin-react': minor
'@openchoreo/backstage-plugin-scaffolder-backend-module': minor
'@openchoreo/backstage-plugin-tech-insights-backend-module-openchoreo': minor
'@openchoreo/backstage-portal-app': minor
'@openchoreo/backstage-portal-backend': minor
'@openchoreo/create-portal': minor
'@openchoreo/openchoreo-auth': minor
'@openchoreo/openchoreo-client-node': minor
---

Follow the names the OpenRiti control plane renamed. This version works only with an OpenRiti control plane.

- Read the `openriti.dev/*` annotations and labels, the `openriti.dev/v1alpha1` API version, and the `x-openriti-backstage-portal` and `x-openriti-component-parameter-repository-*` schema extensions.
- Read the Helm chart's `OPENRITI_*` environment variables, and configure the portal under an `openriti:` app-config section instead of `openchoreo:`.
- The sign-in provider is now `openriti-auth`, so its redirect URI is `/api/auth/openriti-auth/handler/frame`. The event-forwarder posts to `/api/events/http/openriti`.
- Cluster-scoped entities live in the `openriti-cluster` catalog namespace, and the scaffolder templates are named `create-openriti-*`.
- The catalog module exports `OpenRitiEntityProvider` instead of `OpenChoreoEntityProvider`.
- The API client types follow the renamed API fields, such as `openriti_clients` and `openriti_security_enabled`.
