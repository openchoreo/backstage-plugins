---
'@openchoreo/backstage-design-system': patch
'@openchoreo/backstage-plugin': patch
'@openchoreo/backstage-plugin-auth-backend-module-openchoreo-auth': patch
'@openchoreo/backstage-plugin-backend': patch
'@openchoreo/backstage-plugin-catalog-backend-module': patch
'@openchoreo/backstage-plugin-catalog-backend-module-openchoreo-users': patch
'@openchoreo/backstage-plugin-common': patch
'@openchoreo/backstage-plugin-openchoreo-ci': patch
'@openchoreo/backstage-plugin-openchoreo-ci-backend': patch
'@openchoreo/backstage-plugin-openchoreo-observability': patch
'@openchoreo/backstage-plugin-openchoreo-observability-backend': patch
'@openchoreo/backstage-plugin-openchoreo-workflows': patch
'@openchoreo/backstage-plugin-openchoreo-workflows-backend': patch
'@openchoreo/backstage-plugin-permission-backend-module-openchoreo-policy': patch
'@openchoreo/backstage-plugin-platform-engineer-core-backend': patch
'@openchoreo/backstage-plugin-react': patch
'@openchoreo/backstage-plugin-scaffolder-backend-module': patch
'@openchoreo/backstage-plugin-tech-insights-backend-module-openchoreo': patch
'@openchoreo/backstage-portal-app': patch
'@openchoreo/backstage-portal-backend': patch
'@openchoreo/cell-diagram': patch
'@openchoreo/create-portal': patch
'@openchoreo/openchoreo-auth': patch
'@openchoreo/openchoreo-client-node': patch
---

Rename OpenChoreo to OpenRiti in user-visible text and show the new OpenRiti logo: the default brand name (sidebar wordmark and sign-in card), the sign-in provider title, the platform version card, scaffolder action and step names, Tech Insights fact titles, permission rule descriptions, create-portal output, package descriptions and READMEs. `OpenChoreoIcon` now draws the OpenRiti icon (brand blue in light mode, white in dark mode); the portal favicons and app icons use the new logo. Package names, plugin and extension ids, config keys, annotations, permission names, scaffolder action ids, log messages and error messages are unchanged. Set `app.branding.name` to keep the old wordmark.
