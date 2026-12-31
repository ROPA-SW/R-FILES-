import { useState } from 'react';
import type { Node } from '../../types';
import type { ArchiveEntry } from '../../core/archive/safety';
import { isExecutable, type ArchiveAssessment } from '../../core/archive/safety';
import { formatSize } from '../../core/utils/format';
import { IconX, IconAlertTriangle, IconFolder, IconFile, IconDownload } from './Icons';

export interface ArchiveInfo {
  format: string;
  capability: string;
  entries: ArchiveEntry[];
  assessment: ArchiveAssessment;
  archiveSize: number;
  error?: string;
  errorCode?: string;
  bytes?: Uint8Array;
}

interface Props {
  info: ArchiveInfo;
  node: Node;
  onExtract: (entries: ArchiveEntry[], destMode: 'new-folder' | 'here' | 'custom', destFolderId: string | null, confirmRatio: boolean) => Promise<void>;
  onClose: () => void;
}

export function ArchiveInspectModal({ info, node, onExtract, onClose }: Props) {
  const [selected, setSelected] = useState<Set<string>>(
    new Set(info.entries.filter(e => e.safe && !e.isDirectory).map(e => e.rawPath)),
  );
  const [search, setSearch] = useState('');
  const [destMode, setDestMode] = useState<'new-folder' | 'here' | 'custom'>('new-folder');
  const [confirmRatio, setConfirmRatio] = useState(false);
  const [extracting, setExtracting] = useState(false);

  const { entries, assessment } = info;

  const filtered = entries.filter(e =>
    e.rawPath.toLowerCase().includes(search.toLowerCase()),
  );

  const toggle = (rawPath: string) => {
    const next = new Set(selected);
    if (next.has(rawPath)) next.delete(rawPath);
    else next.add(rawPath);
    setSelected(next);
  };

  const toggleAll = () => {
    const safeFiles = entries.filter(e => e.safe && !e.isDirectory);
    if (selected.size === safeFiles.length) setSelected(new Set());
    else setSelected(new Set(safeFiles.map(e => e.rawPath)));
  };

  const handleExtract = async () => {
    if (assessment.suspiciousRatio && !confirmRatio) {
      setConfirmRatio(true);
      return;
    }
    setExtracting(true);
    try {
      const entriesToExtract = entries.filter(e => selected.has(e.rawPath) && e.safe);
      await onExtract(entriesToExtract, destMode, null, confirmRatio);
      onClose();
    } finally {
      setExtracting(false);
    }
  };

  const safeFiles = entries.filter(e => e.safe && !e.isDirectory);
  const unsafeEntries = entries.filter(e => !e.safe);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal archive-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Archive Contents — {node.name}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX size={18} /></button>
        </div>

        <div className="archive-modal-body">
          <input
            className="form-input archive-search"
            placeholder="Search entries…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          {assessment.suspiciousRatio && !confirmRatio && (
            <div className="archive-warning">
              <IconAlertTriangle size={14} />
              <span>High compression ratio ({assessment.ratio.toFixed(0)}×). Extraction requires confirmation.</span>
            </div>
          )}
          {confirmRatio && assessment.suspiciousRatio && (
            <div className="archive-warning confirmed">
              <IconAlertTriangle size={14} />
              <span>Ratio confirmed. Click Extract again to proceed.</span>
            </div>
          )}

          <div className="archive-entry-list">
            <div className="archive-entry-header">
              <input
                type="checkbox"
                checked={selected.size === safeFiles.length && safeFiles.length > 0}
                onChange={toggleAll}
              />
              <span>Name</span>
              <span>Size</span>
              <span>Flags</span>
            </div>
            {filtered.map(entry => (
              <div
                key={entry.rawPath}
                className={`archive-entry ${!entry.safe ? 'unsafe' : ''} ${entry.isDirectory ? 'directory' : ''}`}
              >
                {!entry.isDirectory && (
                  <input
                    type="checkbox"
                    checked={selected.has(entry.rawPath)}
                    onChange={() => toggle(entry.rawPath)}
                    disabled={!entry.safe}
                  />
                )}
                {entry.isDirectory ? <IconFolder size={16} /> : <IconFile size={16} />}
                <span className="entry-name" title={entry.rawPath}>
                  {entry.rawPath}
                  {!entry.safe && <span className="entry-unsafe-reason"> ({entry.unsafeReason})</span>}
                </span>
                <span className="entry-size">{entry.isDirectory ? '—' : formatSize(entry.size)}</span>
                <span className="entry-flags">
                  {!entry.safe && <span className="badge-unsafe">Unsafe</span>}
                  {!entry.isDirectory && isExecutable(entry.path) && (
                    <span className="badge-executable">Executable</span>
                  )}
                </span>
              </div>
            ))}
          </div>

          {unsafeEntries.length > 0 && (
            <div className="archive-unsafe-note">
              <IconAlertTriangle size={14} />
              <span>{unsafeEntries.length} unsafe entr{unsafeEntries.length === 1 ? 'y' : 'ies'} blocked from extraction</span>
            </div>
          )}

          <div className="archive-dest-options">
            <label className="radio-label">
              <input
                type="radio"
                checked={destMode === 'new-folder'}
                onChange={() => setDestMode('new-folder')}
              />
              New folder named after archive (default, safest)
            </label>
            <label className="radio-label">
              <input
                type="radio"
                checked={destMode === 'here'}
                onChange={() => setDestMode('here')}
              />
              Extract here (current folder)
            </label>
          </div>
        </div>

        <div className="modal-footer">
          <span className="extract-count">{selected.size} of {safeFiles.length} files selected</span>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            onClick={handleExtract}
            disabled={selected.size === 0 || extracting || assessment.tooLarge || assessment.tooManyEntries}
          >
            <IconDownload size={16} />
            {extracting ? 'Extracting…' : confirmRatio && assessment.suspiciousRatio ? 'Confirm & Extract' : 'Extract Selected'}
          </button>
        </div>
      </div>
    </div>
  );
}
