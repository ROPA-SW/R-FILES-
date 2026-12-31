import { useState, useEffect } from 'react';
import type { Node } from '../../types';
import { adapter } from '../../core/fs/adapter';
import { previewBatchRename, DEFAULT_RULE, type RenameRule, type RenamePreview } from '../../core/fs/batchRename';
import { IconX } from './Icons';

interface Props {
  nodes: Node[];
  onApply: (previews: RenamePreview[]) => Promise<void>;
  onClose: () => void;
}

export function BatchRenameDialog({ nodes, onApply, onClose }: Props) {
  const [rule, setRule] = useState<RenameRule>(DEFAULT_RULE);
  const [previews, setPreviews] = useState<RenamePreview[]>([]);
  const [regexError, setRegexError] = useState<string | undefined>();
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    (async () => {
      const parentId = nodes[0]?.parentId ?? null;
      const siblings = await adapter.listChildren(parentId);
      const siblingNames = new Set(siblings.map(n => n.name));
      const result = previewBatchRename(nodes, rule, siblingNames);
      setPreviews(result.previews);
      setRegexError(result.regexError);
    })();
  }, [rule, nodes]);

  const hasConflict = previews.some(p => p.conflict);
  const hasInvalid = previews.some(p => p.invalid);
  const canApply = !hasConflict && !hasInvalid && !regexError && previews.some(p => !p.unchanged);

  const handleApply = async () => {
    setApplying(true);
    try {
      await onApply(previews);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  const update = (patch: Partial<RenameRule>) => setRule(r => ({ ...r, ...patch }));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal batch-rename-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Batch Rename ({nodes.length} items)</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX size={18} /></button>
        </div>
        <div className="batch-rename-body">
          <div className="batch-rename-controls">
            <div className="control-row">
              <label>Find</label>
              <input
                className="form-input"
                value={rule.find}
                onChange={e => update({ find: e.target.value })}
                placeholder="text to find"
              />
              <label>Replace</label>
              <input
                className="form-input"
                value={rule.replace}
                onChange={e => update({ replace: e.target.value })}
                placeholder="replacement"
              />
            </div>
            <div className="control-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={rule.useRegex}
                  onChange={e => update({ useRegex: e.target.checked })}
                />
                Regex
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={rule.caseSensitive}
                  onChange={e => update({ caseSensitive: e.target.checked })}
                />
                Case sensitive
              </label>
              <select
                value={rule.caseTransform ?? 'none'}
                onChange={e => update({ caseTransform: e.target.value as RenameRule['caseTransform'] })}
              >
                <option value="none">No case change</option>
                <option value="lower">lowercase</option>
                <option value="upper">UPPERCASE</option>
                <option value="title">Title Case</option>
              </select>
            </div>
            <div className="control-row">
              <label>Prefix</label>
              <input
                className="form-input"
                value={rule.prefix}
                onChange={e => update({ prefix: e.target.value })}
                placeholder="added before name"
              />
              <label>Suffix</label>
              <input
                className="form-input"
                value={rule.suffix}
                onChange={e => update({ suffix: e.target.value })}
                placeholder="added after name"
              />
            </div>
            <div className="control-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={!!rule.numbering}
                  onChange={e => update({ numbering: e.target.checked ? { start: 1, padding: 2, position: 'prefix' } : undefined })}
                />
                Numbering
              </label>
              {rule.numbering && (
                <>
                  <input
                    type="number"
                    className="form-input form-input-sm"
                    value={rule.numbering.start}
                    onChange={e => update({ numbering: { ...rule.numbering!, start: parseInt(e.target.value) || 1 } })}
                    style={{ width: 60 }}
                  />
                  <select
                    value={rule.numbering.padding}
                    onChange={e => update({ numbering: { ...rule.numbering!, padding: parseInt(e.target.value) } })}
                  >
                    <option value={1}>pad 1</option>
                    <option value={2}>pad 2</option>
                    <option value={3}>pad 3</option>
                    <option value={4}>pad 4</option>
                  </select>
                  <select
                    value={rule.numbering.position}
                    onChange={e => update({ numbering: { ...rule.numbering!, position: e.target.value as 'prefix' | 'suffix' } })}
                  >
                    <option value="prefix">prefix</option>
                    <option value="suffix">suffix</option>
                  </select>
                </>
              )}
            </div>
            {regexError && <div className="regex-error">{regexError}</div>}
          </div>

          <div className="batch-rename-preview" data-testid="batch-rename-preview">
            <div className="preview-header">
              <span>From</span>
              <span></span>
              <span>To</span>
              <span>Status</span>
            </div>
            <div className="preview-list">
              {previews.map(p => (
                <div
                  key={p.id}
                  className={`preview-row ${p.conflict ? 'conflict' : ''} ${p.invalid ? 'invalid' : ''} ${p.unchanged ? 'unchanged' : ''}`}
                >
                  <span className="preview-from" title={p.from}>{p.from}</span>
                  <span className="preview-arrow">→</span>
                  <span className="preview-to" title={p.to}>{p.to}</span>
                  <span className="preview-status">
                    {p.invalid && <span className="badge-invalid">{p.invalid}</span>}
                    {!p.invalid && p.conflict && <span className="badge-conflict">Conflict</span>}
                    {!p.invalid && !p.conflict && p.unchanged && <span className="badge-unchanged">Unchanged</span>}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <span className="preview-count">
            {previews.filter(p => !p.unchanged).length} of {previews.length} will change
          </span>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            data-testid="batch-rename-apply"
            onClick={handleApply}
            disabled={!canApply || applying}
          >
            {applying ? 'Renaming…' : 'Apply Rename'}
          </button>
        </div>
      </div>
    </div>
  );
}
