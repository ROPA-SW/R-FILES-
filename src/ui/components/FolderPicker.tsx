import { useEffect, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import type { Node } from '../../types';
import { IconFolderFilled, IconX, IconChevronRight } from './Icons';

interface Props {
  title: string;
  confirmLabel: string;
  onConfirm: (folderId: string | null) => void;
  onClose: () => void;
  excludeIds?: Set<string>;
}

export function FolderPicker({ title, confirmLabel, onConfirm, onClose, excludeIds = new Set() }: Props) {
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [children, setChildren] = useState<Node[]>([]);
  const [crumbs, setCrumbs] = useState<Node[]>([]);

  useEffect(() => {
    loadFolder(currentId);
  }, [currentId]);

  const loadFolder = async (id: string | null) => {
    const nodes = await adapter.listChildren(id);
    setChildren(nodes.filter(n => n.kind === 'folder'));
    if (id) {
      setCrumbs(await adapter.getBreadcrumbs(id));
    } else {
      setCrumbs([]);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal folder-picker" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX size={18} /></button>
        </div>
        <div className="folder-picker-breadcrumbs">
          <button className="crumb" onClick={() => setCurrentId(null)}>Home</button>
          {crumbs.map(c => (
            <span key={c.id} className="crumb-segment">
              <IconChevronRight size={12} />
              <button className="crumb" onClick={() => setCurrentId(c.id)}>{c.name}</button>
            </span>
          ))}
        </div>
        <div className="folder-picker-list">
          {children.length === 0 ? (
            <p className="text-secondary" style={{ padding: 16 }}>No subfolders</p>
          ) : children.map(folder => {
            const excluded = excludeIds.has(folder.id);
            return (
              <button
                key={folder.id}
                className={`folder-picker-item ${excluded ? 'excluded' : ''}`}
                onClick={() => !excluded && setCurrentId(folder.id)}
                disabled={excluded}
                title={excluded ? 'Cannot compare a folder with itself or its subfolders' : undefined}
              >
                <IconFolderFilled size={20} className="icon-folder" />
                <span>{folder.name}</span>
                {excluded ? (
                  <span className="text-tertiary text-xs">excluded</span>
                ) : (
                  <IconChevronRight size={16} />
                )}
              </button>
            );
          })}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => onConfirm(currentId)}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
