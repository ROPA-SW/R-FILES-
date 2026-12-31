import { useState } from 'react';
import { IconAlertTriangle } from './Icons';

export type ConflictAction = 'replace' | 'keep-both' | 'skip' | 'cancel';

export interface ConflictResolutionChoice {
  action: ConflictAction;
  applyToAll: boolean;
}

interface ConflictDialogProps {
  itemName: string;
  itemKind: 'file' | 'folder';
  existingCount: number;
  remainingConflicts: number;
  onResolve: (choice: ConflictResolutionChoice) => void;
}

export function ConflictDialog({
  itemName,
  itemKind,
  existingCount,
  remainingConflicts,
  onResolve,
}: ConflictDialogProps) {
  const [applyToAll, setApplyToAll] = useState(false);

  return (
    <div className="modal-backdrop" onClick={() => onResolve({ action: 'cancel', applyToAll: false })}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-dialog-title"
        onClick={e => e.stopPropagation()}
      >
        <h3 id="conflict-dialog-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconAlertTriangle size={18} />
          Item already exists
        </h3>
        <p className="text-secondary text-sm" style={{ marginTop: 8, marginBottom: 12 }}>
          A {itemKind} named <strong>“{itemName}”</strong> already exists in the destination
          {existingCount > 1 ? ` (${remainingConflicts} conflict(s) remaining)` : ''}.
          Choose how to proceed:
        </p>

        {remainingConflicts > 1 && (
          <label className="conflict-apply-all">
            <input
              type="checkbox"
              checked={applyToAll}
              onChange={e => setApplyToAll(e.target.checked)}
            />
            <span>Apply this choice to all remaining conflicts ({remainingConflicts})</span>
          </label>
        )}

        <div className="modal-actions conflict-actions">
          <button
            className="btn btn-secondary"
            onClick={() => onResolve({ action: 'cancel', applyToAll: false })}
          >
            Cancel
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => onResolve({ action: 'skip', applyToAll })}
          >
            {applyToAll ? 'Skip all' : 'Skip'}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => onResolve({ action: 'keep-both', applyToAll })}
          >
            {applyToAll ? 'Keep both (all)' : 'Keep both'}
          </button>
          <button
            className="btn btn-danger"
            onClick={() => onResolve({ action: 'replace', applyToAll })}
          >
            {applyToAll ? 'Replace all' : 'Replace'}
          </button>
        </div>
      </div>
    </div>
  );
}
