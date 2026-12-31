export interface RollbackFailure {
  id: string;
  label?: string;
  step: string;
  error: string;
}

export type IntegrityErrorCode =
  | 'MISSING_BLOB'
  | 'CIRCULAR_REFERENCE'
  | 'CORRUPT_METADATA'
  | 'NAME_CONFLICT'
  | 'INVALID_DESTINATION';

/**
 * Structured error for filesystem integrity violations (missing source blobs,
 * circular references, invalid destinations, or sibling name collisions).
 */
export class IntegrityError extends Error {
  readonly code: IntegrityErrorCode;
  readonly nodeId?: string;

  constructor(code: IntegrityErrorCode, message: string, nodeId?: string) {
    super(message);
    this.name = 'IntegrityError';
    this.code = code;
    this.nodeId = nodeId;
  }
}

/**
 * Structured error thrown when a multi-step filesystem operation fails
 * (or is cancelled) and one or more rollback steps also fail.
 * Preserves both the original cause and exact identifiers requiring inspection.
 */
export class RecoveryError extends Error {
  readonly code = 'INCOMPLETE_RECOVERY';
  readonly operation: string;
  readonly originalError: unknown;
  readonly failedSteps: RollbackFailure[];
  readonly completedIds: string[];

  constructor(
    operation: string,
    originalError: unknown,
    failedSteps: RollbackFailure[],
    completedIds: string[] = [],
  ) {
    const baseMsg = originalError instanceof Error ? originalError.message : String(originalError);
    const failedSummary = failedSteps
      .map(f => `${f.label ?? f.id} (${f.step}: ${f.error})`)
      .join('; ');
    super(
      `${operation} failed (${baseMsg}) and rollback was incomplete for ${failedSteps.length} item(s): ${failedSummary}`,
    );
    this.name = 'RecoveryError';
    this.operation = operation;
    this.originalError = originalError;
    this.failedSteps = failedSteps;
    this.completedIds = completedIds;
  }
}

export interface MultiItemResult {
  succeededIds: string[];
  failedItems: { id: string; error: string }[];
  rolledBack: boolean;
}

export function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
