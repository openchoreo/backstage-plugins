---
'@openchoreo/backstage-plugin-tech-insights-backend-module-dynamic-checks': patch
---

The OpenChoreo starter checks gain "Latest build succeeded" (Bronze), "Production deployments are
ready" (Silver), "Alert rules are configured" (Silver) and "No unacknowledged production incidents"
(Gold), and drop "CODEOWNERS file exists" and "Security policy exists". The incidents check shows
no result until every environment with observability has returned its alert counts. Databases
already seeded with the starter checks keep their earlier checks.
