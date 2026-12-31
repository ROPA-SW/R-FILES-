import { useEffect, useRef } from 'react';
import type { Node as FsNode } from '../../types';
import { useAppStore } from '../../core/store/state';
import { opToggleFavorite, opBulkFavorite } from '../../core/fs/operations';
import { formatErrorMessage } from '../../core/fs/errors';
import { useInteractionMode } from '../hooks/useInteractionMode';
import { captureNodeSpatialOrigin } from '../utils/dom';
import { showStatusToast } from './UndoToast';
import {
  IconEye,
  IconEdit,
  IconCopy,
  IconMove,
  IconStar,
  IconTrash,
  IconRotateCcw,
  IconInfo,
  IconCheckSquare,
  IconFolder,
  IconLayers,
} from './Icons';

interface ContextMenuProps {
  x: number;
  y: number;
  node: FsNode;
  selectedNodes: FsNode[];
  onClose: () => void;
  onRename: (node: FsNode) => void;
  onMove: (nodes: FsNode[]) => void;
  onCopy: (nodes: FsNode[]) => void;
  onDelete: (nodes: FsNode[]) => void;
  onRestore: (nodes: FsNode[]) => void;
  onPermanentDelete: (nodes: FsNode[]) => void;
  refresh: () => void;
}

export function ContextMenu({
  x,
  y,
  node,
  selectedNodes,
  onClose,
  onRename,
  onMove,
  onCopy,
  onDelete,
  onRestore,
  onPermanentDelete,
  refresh,
}: ContextMenuProps) {
  const {
    activeFilter,
    setCurrentFolder,
    setInspectorId,
    openQuickPeek,
    openCompare,
    openBatchRename,
    setMobileSelectMode,
    setSelectedIds,
  } = useAppStore();
  const { isTouch } = useInteractionMode();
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

  const inTrash = activeFilter === 'trash' || node.trashedAt !== null;
  const isMulti = selectedNodes.length > 1;
  const targets = isMulti ? selectedNodes : [node];
  const itemClass = isTouch ? 'sheet-item' : 'context-item';

  const handleToggleFavorite = async () => {
    onClose();
    try {
      if (isMulti) {
        await opBulkFavorite(targets);
        showStatusToast(`Updated favorites for ${targets.length} item${targets.length > 1 ? 's' : ''}`, 'success');
      } else {
        await opToggleFavorite(node.id);
        showStatusToast(node.favorite ? 'Removed from Favorites' : 'Added to Favorites', 'success');
      }
      refresh();
    } catch (err) {
      showStatusToast(formatErrorMessage(err), 'error');
    }
  };

  const menuContent = inTrash ? (
    <>
      <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onRestore(targets); }}>
        <IconRotateCcw size={16} /> Restore {isMulti ? `(${targets.length})` : ''}
      </button>
      <button role="menuitem" type="button" className={`${itemClass} danger`} onClick={() => { onClose(); onPermanentDelete(targets); }}>
        <IconTrash size={16} /> Delete permanently
      </button>
    </>
  ) : (
    <>
      {!isMulti && (
        <>
          {node.kind === 'folder' && (
            <button
              role="menuitem"
              type="button"
              className={itemClass}
              onClick={() => {
                const origin = captureNodeSpatialOrigin(node.id, 'folder');
                onClose();
                setCurrentFolder(node.id, origin);
              }}
            >
              <IconFolder size={16} /> Open folder
            </button>
          )}
          <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); openQuickPeek(node); }}>
            <IconEye size={16} /> Quick Peek
          </button>
          <button
            role="menuitem"
            type="button"
            className={itemClass}
            onClick={() => {
              const origin = captureNodeSpatialOrigin(node.id, 'details');
              onClose();
              setInspectorId(node.id, origin);
            }}
          >
            <IconInfo size={16} /> Details
          </button>
        </>
      )}
      {isTouch && (
        <button
          role="menuitem"
          type="button"
          className={itemClass}
          onClick={() => {
            onClose();
            setMobileSelectMode(true);
            setSelectedIds(new Set([node.id]));
          }}
        >
          <IconCheckSquare size={16} /> Select
        </button>
      )}
      {!isMulti && (
        <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onRename(node); }}>
          <IconEdit size={16} /> Rename
        </button>
      )}
      {isMulti && (
        <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); openBatchRename(targets.map(n => n.id)); }}>
          <IconEdit size={16} /> Batch rename ({targets.length})
        </button>
      )}
      <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onCopy(targets); }}>
        <IconCopy size={16} /> Copy to…
      </button>
      <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); onMove(targets); }}>
        <IconMove size={16} /> Move to…
      </button>
      {!isMulti && node.kind === 'file' && (
        <button role="menuitem" type="button" className={itemClass} onClick={() => { onClose(); openCompare(node); }}>
          <IconLayers size={16} /> Compare
        </button>
      )}
      <button role="menuitem" type="button" className={itemClass} onClick={() => void handleToggleFavorite()}>
        <IconStar size={16} /> {isMulti ? `Toggle favorite (${targets.length})` : node.favorite ? 'Remove favorite' : 'Add favorite'}
      </button>
      <button role="menuitem" type="button" className={`${itemClass} danger`} onClick={() => { onClose(); onDelete(targets); }}>
        <IconTrash size={16} /> Move to trash {isMulti ? `(${targets.length})` : ''}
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
          aria-label={`Actions for ${node.name}`}
        >
          <div className="sheet-handle" />
          <div style={{ padding: '0 14px 10px', fontWeight: 600, fontSize: 14, color: 'var(--text-secondary)' }}>
            {isMulti ? `${targets.length} items selected` : node.name}
          </div>
          <div className="sheet-list">{menuContent}</div>
        </div>
      </div>
    );
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const left = Math.max(12, Math.min(x, vw - 228));
  const top = Math.max(12, Math.min(y, vh - 352));

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left, top }}
      onClick={e => e.stopPropagation()}
      role="menu"
      aria-label={`Actions for ${node.name}`}
    >
      {menuContent}
    </div>
  );
}
