import { useEffect, useState, useCallback, useRef } from 'react';
import { adapter } from '../../core/fs/adapter';
import { parseQuery } from '../../core/search/query';
import { useAppStore } from '../../core/store/state';
import { useInteractionMode } from '../hooks/useInteractionMode';
import type { Node } from '../../types';
import { FileCard } from './FileCard';
import { QuickPeek } from './QuickPeek';
import { WorkspaceMenu } from './WorkspaceMenu';
import { captureNodeSpatialOrigin, findNodeElement } from '../utils/dom';
import { IconFolder, IconUpload, IconPlus, IconAlertTriangle, IconRefresh } from './Icons';
import { formatErrorMessage } from '../../core/fs/errors';

interface FileBrowserProps {
  onContextMenu: (node: Node, x: number, y: number) => void;
  onOpenFolder: (id: string) => void;
  onCreateFolder: () => void;
  onImport: (files?: FileList) => void | Promise<void>;
  onPaste?: () => void;
  refreshKey: number;
}

const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'bz2']);
const LONG_PRESS_MS = 450;
const MOVE_CANCEL_PX = 10;
const BLANK_DOUBLE_TAP_MS = 320;

export function FileBrowser({
  onContextMenu,
  onOpenFolder,
  onCreateFolder,
  onImport,
  onPaste,
  refreshKey,
}: FileBrowserProps) {
  const {
    currentFolderId,
    activeFilter,
    searchQuery,
    sortKey,
    sortDir,
    viewMode,
    showHidden,
    showExtensions,
    selectedIds,
    focusedId,
    lastSelectedId,
    mobileSelectMode,
    quickPeekNode,
    workspaceMenu,
    setSelectedIds,
    toggleSelected,
    setFocused,
    setLastSelectedId,
    setInspectorId,
    setMobileSelectMode,
    openQuickPeek,
    closeQuickPeek,
    openWorkspaceMenu,
    closeWorkspaceMenu,
  } = useAppStore();

  const { isTouch } = useInteractionMode();

  const [nodes, setNodes] = useState<Node[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const requestIdRef = useRef(0);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; id: string } | null>(null);
  const longPressTriggeredRef = useRef(false);
  const lastBlankTapRef = useRef<number>(0);

  const loadNodes = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      let result: Node[] = [];
      if (searchQuery.trim()) {
        const parsed = parseQuery(searchQuery);
        result = await adapter.search({
          ...parsed,
          trashed: activeFilter === 'trash' ? true : parsed.trashed,
        });
      } else if (activeFilter === 'trash') {
        result = await adapter.getTrashed();
      } else if (activeFilter === 'recent') {
        result = await adapter.getRecent(30);
      } else if (activeFilter === 'favorites') {
        result = await adapter.getFavorites();
      } else if (activeFilter === 'large') {
        result = await adapter.getLargeFiles(1024 * 1024);
      } else if (activeFilter === 'archives') {
        const all = await adapter.listAll(false);
        result = all.filter(n => n.kind === 'file' && ARCHIVE_EXTS.has(n.ext.toLowerCase()));
      } else if (activeFilter === 'all') {
        result = await adapter.listAll(false);
      } else {
        result = await adapter.listChildren(currentFolderId);
      }

      if (!showHidden) {
        result = result.filter(n => !n.name.startsWith('.'));
      }

      result.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        let cmp = 0;
        switch (sortKey) {
          case 'name': cmp = a.name.localeCompare(b.name); break;
          case 'size': cmp = a.size - b.size; break;
          case 'type': cmp = a.ext.localeCompare(b.ext); break;
          case 'createdAt': cmp = a.createdAt - b.createdAt; break;
          case 'modifiedAt': cmp = a.modifiedAt - b.modifiedAt; break;
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });

      if (reqId === requestIdRef.current) {
        setNodes(result);
      }
    } catch (err) {
      if (reqId === requestIdRef.current) {
        setLoadError(formatErrorMessage(err));
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentFolderId, activeFilter, searchQuery, sortKey, sortDir, showHidden, refreshKey]);

  useEffect(() => {
    void loadNodes();
  }, [loadNodes]);

  useEffect(() => {
    const onRefresh = () => { void loadNodes(); };
    window.addEventListener('rfiles:refresh', onRefresh);
    return () => window.removeEventListener('rfiles:refresh', onRefresh);
  }, [loadNodes]);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartRef.current = null;
  };

  useEffect(() => cancelLongPress, []);

  const openNode = useCallback((node: Node) => {
    const origin = captureNodeSpatialOrigin(
      node.id,
      node.kind === 'folder' ? 'folder' : 'details',
    );
    if (node.trashedAt !== null) {
      setInspectorId(node.id, origin);
      return;
    }
    if (node.kind === 'folder') {
      onOpenFolder(node.id);
    } else {
      setInspectorId(node.id, origin);
    }
  }, [onOpenFolder, setInspectorId]);

  const selectRange = (targetId: string) => {
    const anchor = lastSelectedId ?? focusedId ?? targetId;
    const startIdx = nodes.findIndex(n => n.id === anchor);
    const endIdx = nodes.findIndex(n => n.id === targetId);
    if (startIdx === -1 || endIdx === -1) {
      setSelectedIds(new Set([targetId]));
      setLastSelectedId(targetId);
      return;
    }
    const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
    const next = new Set(selectedIds);
    for (let i = from; i <= to; i++) {
      next.add(nodes[i].id);
    }
    setSelectedIds(next);
  };

  const handleItemClick = (node: Node, e: React.MouseEvent) => {
    e.stopPropagation();
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    setFocused(node.id);

    if (isTouch) {
      if (mobileSelectMode || selectedIds.size > 0) {
        toggleSelected(node.id);
      } else {
        openNode(node);
      }
      return;
    }

    if (e.shiftKey) {
      selectRange(node.id);
    } else if (e.metaKey || e.ctrlKey) {
      toggleSelected(node.id);
    } else {
      setSelectedIds(new Set([node.id]));
      setLastSelectedId(node.id);
    }
  };

  const handleItemTouchStart = (node: Node, e: React.TouchEvent) => {
    if (!isTouch) return;
    if (e.touches.length === 2) {
      cancelLongPress();
      longPressTriggeredRef.current = true;
      openQuickPeek(node);
      return;
    }
    if (e.touches.length !== 1) return;

    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, id: node.id };
    longPressTriggeredRef.current = false;

    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      setMobileSelectMode(true);
      // Always add the long-pressed item instead of accidentally toggling it off
      const next = new Set(useAppStore.getState().selectedIds);
      next.add(node.id);
      setSelectedIds(next);
      setLastSelectedId(node.id);
      setFocused(node.id);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(12); } catch { /* ignore */ }
      }
      longPressTimerRef.current = null;
    }, LONG_PRESS_MS);
  };

  const handleItemTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current || e.touches.length !== 1) {
      cancelLongPress();
      return;
    }
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartRef.current.y);
    if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
      cancelLongPress();
    }
  };

  const handleItemTouchEnd = () => {
    cancelLongPress();
  };

  const handleBlankClick = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    if (!mobileSelectMode) {
      setSelectedIds(new Set());
    }
    closeWorkspaceMenu();
  };

  const handleBlankContextMenu = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    e.preventDefault();
    openWorkspaceMenu({ x: e.clientX, y: e.clientY });
  };

  const handleBlankTouchEnd = (e: React.TouchEvent) => {
    if (e.target !== e.currentTarget || !isTouch) return;
    const now = Date.now();
    if (now - lastBlankTapRef.current < BLANK_DOUBLE_TAP_MS) {
      lastBlankTapRef.current = 0;
      const touch = e.changedTouches[0];
      openWorkspaceMenu({ x: touch?.clientX ?? 120, y: touch?.clientY ?? 200 });
    } else {
      lastBlankTapRef.current = now;
    }
  };

  const focusNodeDom = (id: string) => {
    requestAnimationFrame(() => {
      const el = findNodeElement(id);
      if (el) {
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (nodes.length === 0) return;
    const idx = focusedId ? nodes.findIndex(n => n.id === focusedId) : -1;

    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      const next = nodes[Math.min(idx + 1, nodes.length - 1)];
      setFocused(next.id);
      focusNodeDom(next.id);
      if (!e.shiftKey) {
        setSelectedIds(new Set([next.id]));
        setLastSelectedId(next.id);
      }
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = nodes[Math.max(idx - 1, 0)];
      setFocused(prev.id);
      focusNodeDom(prev.id);
      if (!e.shiftKey) {
        setSelectedIds(new Set([prev.id]));
        setLastSelectedId(prev.id);
      }
    } else if (e.key === 'Enter' && idx >= 0) {
      e.preventDefault();
      openNode(nodes[idx]);
    } else if (e.key === ' ' && idx >= 0) {
      e.preventDefault();
      toggleSelected(nodes[idx].id);
    } else if (e.key === 'Escape') {
      setSelectedIds(new Set());
      setMobileSelectMode(false);
      closeWorkspaceMenu();
      closeQuickPeek();
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) {
      void onImport(e.dataTransfer.files);
    }
  };

  const getEmptyState = () => {
    if (searchQuery.trim()) {
      return {
        title: 'No matching files',
        desc: 'Try a different search query or filter.',
        showActions: false,
      };
    }
    switch (activeFilter) {
      case 'trash':
        return {
          title: 'Trash is empty',
          desc: 'Deleted items appear here before permanent removal.',
          showActions: false,
        };
      case 'favorites':
        return {
          title: 'No favorites yet',
          desc: 'Star files or folders to keep them close at hand.',
          showActions: false,
        };
      case 'recent':
        return {
          title: 'No recent items',
          desc: 'Files you open or modify will show up here.',
          showActions: false,
        };
      case 'large':
        return {
          title: 'No large files',
          desc: 'No files over 1 MB were found in your storage.',
          showActions: false,
        };
      case 'archives':
        return {
          title: 'No archives found',
          desc: 'Import a ZIP, TAR, or GZIP archive to inspect or extract it here.',
          showActions: true,
        };
      case 'all':
        return {
          title: 'No files yet',
          desc: 'Create a folder or import files to get started.',
          showActions: true,
        };
      default:
        return {
          title: 'This folder is empty',
          desc: 'Create a folder or import files to get started.',
          showActions: true,
        };
    }
  };

  const showCheckbox = !isTouch || mobileSelectMode;
  const empty = getEmptyState();

  return (
    <div
      className={`file-browser ${dragOver ? 'drag-over' : ''}`}
      onClick={handleBlankClick}
      onContextMenu={handleBlankContextMenu}
      onTouchEnd={handleBlankTouchEnd}
      onKeyDown={handleKeyDown}
      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      tabIndex={0}
      aria-label="File browser workspace"
    >
      {loading && (
        <div
          className={viewMode === 'grid' ? 'file-grid' : 'file-list'}
          aria-busy="true"
          aria-label="Loading files"
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className={viewMode === 'grid' ? 'file-card skeleton-card' : 'file-row skeleton-row'}
              aria-hidden="true"
            >
              <div className="skeleton-block" style={{ height: viewMode === 'grid' ? 56 : 20, borderRadius: 10 }} />
              <div className="skeleton-block" style={{ height: 14, width: viewMode === 'grid' ? '72%' : '45%', marginTop: viewMode === 'grid' ? 10 : 0 }} />
            </div>
          ))}
        </div>
      )}

      {!loading && loadError && (
        <div className="empty-state" role="alert">
          <IconAlertTriangle size={36} />
          <h3>Could not load items</h3>
          <p className="muted">{loadError}</p>
          <button type="button" className="btn btn-primary" onClick={() => void loadNodes()}>
            <IconRefresh size={15} /> Retry
          </button>
        </div>
      )}

      {!loading && !loadError && nodes.length === 0 && (
        <div className="empty-state">
          <IconFolder size={44} />
          <h3>{empty.title}</h3>
          <p className="muted">{empty.desc}</p>
          {empty.showActions && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" className="btn" onClick={onCreateFolder}><IconPlus size={15} /> New folder</button>
              <button type="button" className="btn btn-primary" onClick={() => void onImport()}><IconUpload size={15} /> Import files</button>
            </div>
          )}
        </div>
      )}

      {!loading && !loadError && nodes.length > 0 && (
        <div className={viewMode === 'grid' ? 'file-grid' : 'file-list'} role={viewMode === 'grid' ? 'grid' : 'table'}>
          {nodes.map(node => (
            <FileCard
              key={node.id}
              node={node}
              viewMode={viewMode}
              selected={selectedIds.has(node.id)}
              focused={focusedId === node.id}
              showExtensions={showExtensions}
              isTouch={isTouch}
              showCheckbox={showCheckbox}
              onClick={e => handleItemClick(node, e)}
              onDoubleClick={() => openNode(node)}
              onToggleCheckbox={() => toggleSelected(node.id)}
              onContextMenu={e => {
                e.preventDefault();
                e.stopPropagation();
                onContextMenu(node, e.clientX, e.clientY);
              }}
              onTouchStart={e => handleItemTouchStart(node, e)}
              onTouchMove={handleItemTouchMove}
              onTouchEnd={handleItemTouchEnd}
              onTouchCancel={cancelLongPress}
            />
          ))}
        </div>
      )}

      {quickPeekNode && (
        <QuickPeek
          node={quickPeekNode}
          onClose={closeQuickPeek}
          onOpen={openNode}
          onInspect={n => setInspectorId(n.id, captureNodeSpatialOrigin(n.id, 'details'))}
        />
      )}

      {workspaceMenu && (
        <WorkspaceMenu
          x={workspaceMenu.x}
          y={workspaceMenu.y}
          isTouch={isTouch}
          onClose={closeWorkspaceMenu}
          onNewFolder={onCreateFolder}
          onImport={() => void onImport()}
          onPaste={onPaste}
          onSelectAll={() => {
            if (isTouch) setMobileSelectMode(true);
            setSelectedIds(new Set(nodes.map(n => n.id)));
          }}
          onRefresh={() => { void loadNodes(); }}
        />
      )}
    </div>
  );
}
