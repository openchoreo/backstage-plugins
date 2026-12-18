---
'@openchoreo/backstage-plugin': patch
---

Stop the environment overrides page from marking a trait as changed just
because it was opened. RJSF fills schema defaults such as `enabled: true` when
a trait's form mounts; for a trait with no saved overrides, that first
`onChange` is now its initial state, as it already was for the component and
workload sections. Each trait also mounts its own form, so later trait tabs get
their defaults too.
