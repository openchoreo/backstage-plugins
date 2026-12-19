---
'@openchoreo/backstage-plugin-backend': patch
'@openchoreo/backstage-plugin': patch
---

An OpenChoreo error while listing an Endpoint's release bindings no longer shows the Endpoint as deployed nowhere. The Endpoint's environment info fails instead of reading the error as no bindings, so its environments, overrides, deployments card and project row show an error or an empty status, not a wrong one.

On the Endpoint's environments page, a failed poll or quiet refetch keeps the environments on screen, and polling carries on. Only a failed first load shows the error.
