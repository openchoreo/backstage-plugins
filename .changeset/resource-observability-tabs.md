---
'@openchoreo/backstage-plugin-openchoreo-observability': minor
'@openchoreo/backstage-plugin-react': patch
'@openchoreo/openchoreo-client-node': minor
---

Show Logs, Events and Metrics tabs on Resource pages, scoped to the Resource.

The tabs reuse the Component pages and query the observer with a Resource
search scope (`namespace`, `project`, `resource`, `environment`). The Metrics
tab shows CPU and memory only, since the observer serves no HTTP metrics for a
Resource, and log and event details name the Resource instead of a component.
An observability module without Resource support answers `501`, which the tabs
report as unsupported.

The observability client spec gains `ResourceSearchScope` and the
`resourceName` and `resourceUid` metadata of log and event entries. Permission
denial messages now name a Resource as a resource rather than a component.
