import { useEffect, useRef } from 'react';
import { useAppStore } from '../../core/store/state';
import {
  IconPlus,
  IconUpload,
  IconClipboard,
  IconCheckSquare,
  IconRefresh,
  IconGrid,
  IconList,
} from './Icons';

interface WorkspaceMenuProps {
  x: number;
  y: number;
  isTouch: boolean;
  onClose: () => void;
  onNewFolder: () => void;
  onImport: () => void;
  onPaste?: () => void;
  onSelectAll: () => void;
  onRefresh: () => void;
}

export function WorkspaceMenu({
  x,
  y,
  isTouch,
  onClose,
  onNewFolder,
  onImport,
  onPaste,
  onSelectAll,
  onRefresh,
}: WorkspaceMenuProps) {
  const { viewMode, setViewMode, clipboard } = useAppStore();
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!isTouch && menuRef.current && !menuRef.current.contains(e.target as globalThis.Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    if (!isTouch) {
      window.addEventListener('pointerdown', onPointerDown);
    }
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [onClose, isTouch]);

  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]');
    first?.focus();
  }, []);

  const itemClass = isTouch ? 'sheet-item' : 'context-item';

  const content = (
    <>
      <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onNewFolder(); }}>
        <IconPlus size={16} /> New folder
      </button>
      <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onImport(); }}>
        <IconUpload size={16} /> Import files
      </button>
      {clipboard && onPaste && (
        <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onPaste(); }}>
          <IconClipboard size={16} /> Paste ({clipboard.nodes.length})
        </button>
      )}
      <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onSelectAll(); }}>
        <IconCheckSquare size={16} /> Select all
      </button>
      <button
        role="menuitem"
        type="button"
        className={itemClass}
        onClick={() => { setViewMode(viewMode === 'grid' ? 'list' : 'grid'); onClose(); }}
      >
        {viewMode === 'grid' ? <IconList size={16} /> : <IconGrid size={16} />}
        Switch to {viewMode === 'grid' ? 'list' : 'grid'} view
      </button>
      <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onRefresh(); }}>
        <IconRefresh size={16} /> Refresh
      </button>
    </>
  );

  if (isTouch) {
    return (
      <div className="sheet-backdrop" onClick={onClose}>
        <div
          ref={menuRef}
          className="sheet-panel"
          onClick={e => e.stopPropagation()}
          role="menu"
          aria-label="Workspace actions"
        >
          <div className="sheet-handle" />
          <div className="sheet-list">{content}</div>
        </div>
      </div>
    );
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const left = Math.max(12, Math.min(x, vw - 228));
  const top = Math.max(12, Math.min(y, vh - 272));

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left, top }}
      onClick={e => e.stopPropagation()}
      role="menu"
      aria-label="Workspace actions"
    >
      {content}
    </div>
  );
}
