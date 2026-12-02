---
'@openchoreo/backstage-plugin-catalog-backend-module': patch
---

Map the `proto` endpoint schema type to the `grpc` API type.
`occ` records gRPC schemas as `proto`, so gRPC APIs created from a workload
descriptor were missing the gRPC type in the catalog.
