import { useEffect, useState, useCallback } from 'react';
import { adapter } from '../../core/fs/adapter';
import { findDuplicates, type DuplicateGroup } from '../../core/fs/duplicates';
import { opTrash } from '../../core/fs/operations';
import { formatSize } from '../../core/utils/format';
import { formatErrorMessage } from '../../core/fs/errors';
import { ConfirmDialog } from '../components/Modals';
import { IconCopyCheck, IconRefresh, IconTrash, IconAlertTriangle, IconCheck } from '../components/Icons';
import type { Node } from '../../types';

function buildPathMap(nodes: Node[]): Map<string, string> {
  const byId = new Map<string, Node>();
  for (const n of nodes) byId.set(n.id, n);
  const paths = new Map<string, string>();
  for (const n of nodes) {
    const parts: string[] = [];
    let cur: string | null = n.parentId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const p = byId.get(cur);
      if (!p) break;
      parts.unshift(p.name);
      cur = p.parentId;
    }
    paths.set(n.id, parts.length > 0 ? parts.join(' / ') : 'Internal Storage');
  }
  return paths;
}

export function DuplicatesView() {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [pathMap, setPathMap] = useState<Map<string, string>>(new Map());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(true);
  const [scanError, setScanError] = useState<string | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);

  const runScan = useCallback(async () => {
    setScanning(true);
    setScanError(null);
    setSelected(new Set());
    try {
      const all = await adapter.listAll(false);
      setPathMap(buildPathMap(all));
      const found = await findDuplicates(all, async (node) => {
        if (!node.contentId) return null;
        const blob = await adapter.getContent(node.contentId);
        return blob ? await blob.arrayBuffer() : null;
      });
      setGroups(found);
    } catch (err) {
      setScanError(formatErrorMessage(err));
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void runScan();
  }, [runScan]);

  const confirmed = groups.filter(g => g.confidence === 'confirmed');
  const probable = groups.filter(g => g.confidence === 'probable');
  const totalWaste = confirmed.reduce((sum, g) => sum + g.wastedBytes, 0);

  const toggle = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleTrashSelected = async () => {
    if (selected.size === 0) return;
    await opTrash(Array.from(selected));
    setConfirmTrash(false);
    await runScan();
  };

  const renderGroup = (group: DuplicateGroup) => (
    <div key={group.key} className="dup-group">
      <div className="dup-group-header">
        <div>
          <strong>{group.nodes.length} identical-size items</strong>
          <span className="dup-meta"> · {formatSize(group.size)} each · {formatSize(group.wastedBytes)} reclaimable</span>
        </div>
        <span className={`dup-badge ${group.confidence === 'confirmed' ? 'confirmed' : 'probable'}`}>
          {group.confidence === 'confirmed' ? (
            <><IconCheck size={12} /> Confirmed SHA-256</>
          ) : (
            <><IconAlertTriangle size={12} /> Incomplete / Probable</>
          )}
        </span>
      </div>
      <div className="dup-items">
        {group.nodes.map(node => {
          const isChecked = selected.has(node.id);
          return (
            <label key={node.id} className={`dup-item ${isChecked ? 'selected' : ''}`}>
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggle(node.id)}
              />
              <div className="dup-item-info">
                <span className="dup-item-name">{node.name}</span>
                <span className="dup-item-path">{pathMap.get(node.id) ?? 'Internal Storage'}</span>
              </div>
              <div className="dup-item-size">
                {formatSize(node.size)}
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="hub-view">
      <div className="hub-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><IconCopyCheck size={22} />Duplicate Finder</h1>
          <p>Compares exact file size first, then SHA-256 content hashes. Files are never deleted automatically.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {selected.size > 0 && (
            <button className="btn btn-danger btn-sm" onClick={() => setConfirmTrash(true)}>
              <IconTrash size={14} /> Move {selected.size} to Trash
            </button>
          )}
          <button className="btn btn-secondary btn-sm" onClick={() => void runScan()} disabled={scanning}>
            <IconRefresh size={14} /> {scanning ? 'Scanning…' : 'Rescan'}
          </button>
        </div>
      </div>

      {scanning && (
        <div className="empty-state">
          <div className="muted">Comparing file sizes and computing SHA-256 content hashes…</div>
        </div>
      )}

      {!scanning && scanError && (
        <div className="empty-state">
          <IconAlertTriangle size={32} />
          <h3>Scan failed</h3>
          <p className="muted">{scanError}</p>
        </div>
      )}

      {!scanning && !scanError && groups.length === 0 && (
        <div className="empty-state">
          <IconCheck size={36} />
          <h3>No duplicates found</h3>
          <p className="muted">All active files appear to have unique contents.</p>
        </div>
      )}

      {!scanning && !scanError && confirmed.length > 0 && (
        <section className="hub-section">
          <div className="hub-section-title">
            Confirmed Duplicates ({confirmed.length} groups · {formatSize(totalWaste)} reclaimable)
          </div>
          {confirmed.map(renderGroup)}
        </section>
      )}

      {!scanning && !scanError && probable.length > 0 && (
        <section className="hub-section">
          <div className="hub-section-title">
            Incomplete Comparisons / Probable ({probable.length} groups)
          </div>
          <p className="text-tertiary text-sm" style={{ marginBottom: 10 }}>
            These files matched on size and name but could not be byte-hashed (e.g., demo placeholders or files over the auto-hash limit). Verify before removing.
          </p>
          {probable.map(renderGroup)}
        </section>
      )}

      {confirmTrash && (
        <ConfirmDialog
          title="Move selected duplicates to Trash"
          message={`Move ${selected.size} selected file(s) to Trash? You can restore them later from Trash.`}
          confirmLabel="Move to Trash"
          danger
          onConfirm={() => void handleTrashSelected()}
          onClose={() => setConfirmTrash(false)}
        />
      )}
    </div>
  );
}
