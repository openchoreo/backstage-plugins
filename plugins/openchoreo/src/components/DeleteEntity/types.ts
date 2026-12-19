/**
 * Status of an entity in OpenRiti.
 */
export type EntityStatus = 'exists' | 'not-found' | 'marked-for-deletion';

/**
 * Result of checking if an entity exists in OpenRiti.
 */
export interface EntityExistsCheckResult {
  /** Whether the check is still in progress */
  loading: boolean;
  /** A background refresh is in flight while data is already on screen. */
  isRefetching: boolean;
  /** Status of the entity in OpenRiti */
  status: EntityStatus | null;
  /** Message to display (for not-found or marked-for-deletion states) */
  message: string | null;
}
