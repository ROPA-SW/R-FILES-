import { useEffect, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import { db } from '../../core/store/db';
import type { Node } from '../../types';
import { IconX, IconAlertTriangle } from './Icons';

const MAX_EDIT_BYTES = 2 * 1024 * 1024; // 2 MB cap for smooth mobile editing

export const EDITABLE_TEXT_EXTS = new Set([
  'txt', 'md', 'json', 'csv', 'xml', 'yaml', 'yml',
  'js', 'ts', 'jsx', 'tsx', 'css', 'html', 'log', 'ini', 'sh',
]);

interface TextEditorModalProps {
  node: Node;
  onSaved: () => void;
  onClose: () => void;
}

export function TextEditorModal({ node, onSaved, onClose }: TextEditorModalProps) {
  const [content, setContent] = useState('');
  const [initialContent, setInitialContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [readOnlyReason, setReadOnlyReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const dirty = !readOnlyReason && content !== initialContent;

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError(null);
      setReadOnlyReason(null);
      try {
        if (!node.contentId || node.origin !== 'imported') {
          if (alive) setReadOnlyReason('This item has no editable local blob.');
          return;
        }
        const blob = await adapter.getContent(node.contentId);
        if (!blob) {
          if (alive) setReadOnlyReason('File content is missing from local storage.');
          return;
        }
        if (blob.size > MAX_EDIT_BYTES) {
          if (alive) setReadOnlyReason('File exceeds the 2 MB inline editor limit.');
          return;
        }
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        // Binary safeguard: reject null bytes to avoid corrupting misnamed binary files
        const probeLen = Math.min(bytes.length, 4096);
        for (let i = 0; i < probeLen; i++) {
          if (bytes[i] === 0) {
            if (alive) setReadOnlyReason('Binary bytes detected — opened as protected read-only.');
            return;
          }
        }
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        if (alive) {
          setContent(text);
          setInitialContent(text);
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Could not load file.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [node]);

  const handleClose = () => {
    if (dirty) {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  };

  const handleSave = async () => {
    if (saving || readOnlyReason || !node.contentId) return;
    setSaving(true);
    setError(null);
    try {
      const nextBlob = new Blob([content], { type: node.mime || 'text/plain;charset=utf-8' });
      await db.transaction('rw', db.nodes, db.blobs, async () => {
        await db.blobs.put({ id: node.contentId!, nodeId: node.id, blob: nextBlob });
        await db.nodes.update(node.id, {
          size: nextBlob.size,
          modifiedAt: Date.now(),
          accessedAt: Date.now(),
          hash: undefined,
        });
      });
      setInitialContent(content);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save file.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={handleClose}>
      <div
        className="modal text-editor-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${node.name}`}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h3 style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {node.name}{dirty ? ' *' : ''}
          </h3>
          <button className="icon-btn" onClick={handleClose} aria-label="Close editor">
            <IconX size={16} />
          </button>
        </div>

        {loading && <p className="text-secondary text-sm">Loading text content…</p>}
        {error && <div className="settings-error" role="alert">{error}</div>}
        {readOnlyReason && (
          <div className="text-secondary text-sm" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 0' }}>
            <IconAlertTriangle size={16} />
            <span>{readOnlyReason}</span>
          </div>
        )}

        {!loading && !readOnlyReason && (
          <textarea
            className="text-editor-area"
            value={content}
            onChange={e => setContent(e.target.value)}
            spellCheck={false}
            aria-label={`Contents of ${node.name}`}
          />
        )}

        {confirmDiscard && (
          <div className="settings-error" style={{ marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <span>Discard unsaved edits?</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
              <button className="btn btn-danger btn-sm" onClick={onClose}>Discard</button>
            </div>
          </div>
        )}

        <div className="modal-actions" style={{ marginTop: 12 }}>
          <button className="btn btn-secondary" onClick={handleClose} disabled={saving}>
            Close
          </button>
          {!readOnlyReason && (
            <button className="btn btn-primary" onClick={() => void handleSave()} disabled={saving || !dirty}>
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
