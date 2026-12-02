# @openchoreo/backstage-plugin-openchoreo-ci

## 1.1.11

### Patch Changes

- 5e1a338: Stop the build configuration editor from adding empty schema-default fields
  (such as `repository.secretRef` and `repository.revision.commit`) as new
  changes when they were never set. Only fields the user actually changed are
  shown in the confirmation dialog and saved (openchoreo/openchoreo#5344).

## 1.1.1

- Compatible release for OpenChoreo 1.1.1.

## 1.1.0

- Initial public release on GitHub Packages, aligned with the OpenChoreo platform release line (`1.1.0`).
