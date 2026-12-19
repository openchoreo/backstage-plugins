import { InputError } from '@backstage/errors';

/** The longest rollback message the OpenChoreo API accepts, in characters. */
const MAX_ROLLBACK_MESSAGE_LENGTH = 1024;

/** The highest revision history limit accepted from the portal. */
const MAX_REVISION_HISTORY_LIMIT = 1000;

/**
 * Validates a revision history limit: null clears the binding's own limit,
 * otherwise a whole number of old revisions to keep.
 */
export function parseHistoryLimit(limit: unknown): number | null {
  if (limit === null) return null;
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 0 ||
    limit > MAX_REVISION_HISTORY_LIMIT
  ) {
    throw new InputError(
      `limit must be null or an integer from 0 to ${MAX_REVISION_HISTORY_LIMIT}`,
    );
  }
  return limit;
}

/** Which binding a request is about; a Component's unless it says otherwise. */
export function parseBindingKind(
  kind: unknown,
): 'component' | 'resource' | 'project' {
  if (kind === undefined || kind === null || kind === 'component') {
    return 'component';
  }
  if (kind === 'resource' || kind === 'project') return kind;
  throw new InputError('kind must be component, resource or project');
}

/**
 * Validates a rollback request's optional message. Returns it without
 * surrounding whitespace, or undefined when none was given.
 */
export function parseRollbackMessage(message: unknown): string | undefined {
  if (message === undefined || message === null) return undefined;
  if (typeof message !== 'string') {
    throw new InputError('message must be a string');
  }
  const trimmed = message.trim();
  if (Array.from(trimmed).length > MAX_ROLLBACK_MESSAGE_LENGTH) {
    throw new InputError(
      `message must be at most ${MAX_ROLLBACK_MESSAGE_LENGTH} characters`,
    );
  }
  return trimmed || undefined;
}

/**
 * Validates a rollback request's optional expectedBindingGeneration: the
 * binding generation the confirmed preview returned. Returns undefined when
 * none was given.
 */
export function parseExpectedBindingGeneration(
  generation: unknown,
): number | undefined {
  if (generation === undefined || generation === null) return undefined;
  if (
    typeof generation !== 'number' ||
    !Number.isSafeInteger(generation) ||
    generation < 1
  ) {
    throw new InputError(
      'expectedBindingGeneration must be a positive integer',
    );
  }
  return generation;
}
