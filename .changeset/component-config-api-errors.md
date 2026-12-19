---
'@openchoreo/backstage-plugin-backend': patch
---

Show the OpenChoreo API's error message when saving a component's traits or
parameters fails, instead of only the HTTP status. For example, a trait
instance name the API rejects now reads `spec.traits[0].instanceName: Invalid
value: "My Trait": ... should match '^[a-z0-9]([-a-z0-9]*[a-z0-9])?$'` rather
than `Failed to update component config: 422 Unprocessable Entity`.
