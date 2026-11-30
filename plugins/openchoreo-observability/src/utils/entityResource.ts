// Copyright 2026 The OpenChoreo Authors
// SPDX-License-Identifier: Apache-2.0

import type { Entity } from '@backstage/catalog-model';
import { CHOREO_ANNOTATIONS } from '@openchoreo/backstage-plugin-common';

/** The OpenChoreo Resource a Resource entity's observability views cover. */
export function entityResourceName(entity: Entity): string | undefined {
  if (entity.kind.toLocaleLowerCase('en-US') !== 'resource') return undefined;
  return entity.metadata.annotations?.[CHOREO_ANNOTATIONS.RESOURCE];
}

/** How an observability view names the kind of entity it shows. */
export function entityKindNoun(entity: Entity): 'component' | 'resource' {
  return entityResourceName(entity) ? 'resource' : 'component';
}
