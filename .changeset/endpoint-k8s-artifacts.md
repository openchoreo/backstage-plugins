---
'@openchoreo/openchoreo-client-node': minor
'@openchoreo/backstage-plugin': minor
'@openchoreo/backstage-plugin-backend': minor
---

Show the Kubernetes artifacts of an Endpoint on its deploy page.

An environment the Endpoint is deployed to gets a **View K8s Artifacts**
button, as a component's environment has. It opens the live resource tree of
the Endpoint's binding there: the routes and policies its releases deploy,
with each resource's health, events and definition. Pods in it offer no logs,
since only a component's binding serves them.

The backend serves the tree and events at `/endpoint-resourcetree` and
`/endpoint-resource-events`.

Sync the OpenChoreo API spec to openchoreo `00b4f614`, which adds the
endpoint release binding's `k8sresources/tree` and `k8sresources/events`
(openchoreo#5768), and declares `endpointName` and `resourceName` on a
rendered release's owner, with `componentName` optional.
