import { useState } from 'react';
import type { Node } from '../../types';
import { IconX } from './Icons';

interface Props {
  selectedNodes: Node[];
  onCompress: (name: string, level: 0 | 6 | 9) => Promise<void>;
  onClose: () => void;
}

export function CompressDialog({ selectedNodes, onCompress, onClose }: Props) {
  const [name, setName] = useState('archive.zip');
  const [level, setLevel] = useState<0 | 6 | 9>(6);
  const [compressing, setCompressing] = useState(false);

  const handleCompress = async () => {
    if (!name.trim()) return;
    setCompressing(true);
    try {
      await onCompress(name.trim(), level);
      onClose();
    } finally {
      setCompressing(false);
    }
  };

  const totalSize = selectedNodes.reduce((sum, n) => sum + (n.kind === 'file' ? n.size : 0), 0);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Compress to ZIP</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX size={18} /></button>
        </div>
        <div className="modal-body">
          <p className="text-secondary" style={{ marginBottom: 12 }}>
            {selectedNodes.length} item{selectedNodes.length !== 1 ? 's' : ''} · {formatSize(totalSize)} total
          </p>
          <label className="form-label">Archive name</label>
          <input
            className="form-input"
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleCompress()}
          />
          <label className="form-label" style={{ marginTop: 12 }}>Compression level</label>
          <div className="compression-levels">
            <label className="radio-label">
              <input type="radio" checked={level === 0} onChange={() => setLevel(0)} />
              Store (no compression, fastest)
            </label>
            <label className="radio-label">
              <input type="radio" checked={level === 6} onChange={() => setLevel(6)} />
              Normal (balanced)
            </label>
            <label className="radio-label">
              <input type="radio" checked={level === 9} onChange={() => setLevel(9)} />
              Maximum (smallest, slowest)
            </label>
          </div>
          <p className="text-tertiary text-sm" style={{ marginTop: 12 }}>
            Demo files without real content will be skipped with a warning.
          </p>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            onClick={handleCompress}
            disabled={!name.trim() || compressing}
          >
            {compressing ? 'Compressing…' : 'Create ZIP'}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}
