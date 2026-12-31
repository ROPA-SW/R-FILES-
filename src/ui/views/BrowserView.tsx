import { useState, useCallback, useEffect, useRef } from 'react';
import { adapter } from '../../core/fs/adapter';
import { descendantIds } from '../../core/fs/compare';
import { normalizeNameKey } from '../../core/fs/operations-base';
import { useAppStore } from '../../core/store/state';
import type { Node } from '../../types';
import { FileBrowser } from '../components/FileBrowser';
import { ContextMenu } from '../components/ContextMenu';
import { Inspector } from '../components/Inspector';
import { FolderPicker } from '../components/FolderPicker';
import { NameDialog, ConfirmDialog } from '../components/Modals';
import { CompressDialog } from '../components/CompressDialog';
import { SelectionToolbar } from '../components/SelectionToolbar';
import { ConflictDialog, type ConflictResolutionChoice } from '../components/ConflictDialog';
import { showStatusToast } from '../components/UndoToast';
import { captureNodeSpatialOrigin } from '../utils/dom';
import { formatErrorMessage } from '../../core/fs/errors';
import type { ArchiveInfo } from '../components/ArchiveInspectModal';
import type { ArchiveEntry } from '../../core/archive/safety';
import {
  opCreateFolder, opRename, opCopy, opTrash, opRestore,
  opPermanentDelete, opToggleFavorite, opBulkTrash, opBulkFavorite,
  opBulkMove, opImport, opExtract, opCompress,
} from '../../core/fs/operations';
import {
  IconGrid, IconList, IconChevronLeft, IconChevronRight,
  IconPlus, IconUpload, IconMenu, IconClipboard, IconX,
} from '../components/Icons';

type DialogState =
  | { type: 'none' }
  | { type: 'rename'; node: Node }
  | { type: 'new-folder' }
  | { type: 'move'; nodes: Node[] }
  | { type: 'copy'; nodes: Node[] }
  | { type: 'delete'; nodes: Node[] }
  | { type: 'permanent-delete'; nodes: Node[] }
  | { type: 'compress'; nodes: Node[] }
  | { type: 'context-menu'; node: Node; x: number; y: number };

interface PendingConflictState {
  itemName: string;
  itemKind: 'file' | 'folder';
  existingCount: number;
  remainingConflicts: number;
}

export function BrowserView() {
  const {
    currentFolderId, setCurrentFolder, viewMode, setViewMode,
    sortKey, sortDir, setSort, searchQuery, setSearchQuery,
    selectedIds, setSelectedIds, sidebarOpen, setSidebarOpen,
    navigateBack, navigateForward, history, historyIndex,
    activeFilter, setInspectorId, clipboard, setClipboard,
    resetSelection,
  } = useAppStore();

  const [dialog, setDialog] = useState<DialogState>({ type: 'none' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [contextNodes, setContextNodes] = useState<Node[]>([]);
  const [selectedNodeObjects, setSelectedNodeObjects] = useState<Node[]>([]);
  const [moveExcludeIds, setMoveExcludeIds] = useState<Set<string>>(new Set());
  const [pendingConflict, setPendingConflict] = useState<PendingConflictState | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const conflictResolverRef = useRef<((choice: ConflictResolutionChoice) => void) | null>(null);

  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

  const runExclusive = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (busyRef.current) return undefined;
    busyRef.current = true;
    setBusy(true);
    try {
      return await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const handleRefresh = () => refresh();
    window.addEventListener('rfiles:refresh', handleRefresh);
    return () => window.removeEventListener('rfiles:refresh', handleRefresh);
  }, [refresh]);

  useEffect(() => {
    let alive = true;
    if (selectedIds.size === 0) {
      setSelectedNodeObjects([]);
      return;
    }
    Promise.all(Array.from(selectedIds).map(id => adapter.getNode(id)))
      .then(results => {
        if (!alive) return;
        setSelectedNodeObjects(results.filter((n): n is Node => Boolean(n)));
      })
      .catch(() => {
        if (alive) setSelectedNodeObjects([]);
      });
    return () => { alive = false; };
  }, [selectedIds, refreshKey]);

  const askConflict = useCallback((state: PendingConflictState): Promise<ConflictResolutionChoice> => {
    return new Promise((resolve) => {
      conflictResolverRef.current = resolve;
      setPendingConflict(state);
    });
  }, []);

  const resolveConflictUI = (choice: ConflictResolutionChoice) => {
    const fn = conflictResolverRef.current;
    conflictResolverRef.current = null;
    setPendingConflict(null);
    fn?.(choice);
  };

  /**
   * Executes single or bulk copy/move with sibling name conflict checks.
   * Uses normalizeNameKey() (Unicode NFC + case folding).
   * Returns { cancelled, processed } so callers never clear cut clipboards on cancel.
   */
  const executeWithConflicts = useCallback(async (
    mode: 'copy' | 'move',
    sourceNodes: Node[],
    targetId: string | null,
  ): Promise<{ cancelled: boolean; processed: number }> => {
    const existingChildren = await adapter.listChildren(targetId);
    const existingByKey = new Map<string, Node>();
    for (const child of existingChildren) {
      existingByKey.set(normalizeNameKey(child.name), child);
    }

    const conflicts = sourceNodes.filter(n => {
      if (mode === 'move' && n.parentId === targetId) return false;
      return existingByKey.has(normalizeNameKey(n.name));
    });

    let globalAction: ConflictResolutionChoice['action'] | null = null;
    let remaining = conflicts.length;

    const toProcess: Node[] = [];
    const toTrashFirst: string[] = [];

    for (const node of sourceNodes) {
      if (mode === 'move' && node.parentId === targetId) continue;
      const key = normalizeNameKey(node.name);
      const existing = existingByKey.get(key);

      if (existing && existing.id !== node.id) {
        let action: ConflictResolutionChoice['action'] | null = globalAction;
        if (!action) {
          const choice = await askConflict({
            itemName: node.name,
            itemKind: node.kind,
            existingCount: conflicts.length,
            remainingConflicts: remaining,
          });
          action = choice.action;
          if (choice.applyToAll && action !== 'cancel') {
            globalAction = action;
          }
        }
        remaining--;

        if (action === 'cancel') {
          return { cancelled: true, processed: 0 };
        }
        if (action === 'skip') {
          continue;
        }
        if (action === 'replace') {
          toTrashFirst.push(existing.id);
        }
      }
      toProcess.push(node);
    }

    if (toTrashFirst.length > 0) {
      await opTrash(toTrashFirst);
    }
    if (toProcess.length === 0) {
      return { cancelled: false, processed: 0 };
    }

    if (mode === 'move') {
      await opBulkMove(toProcess, targetId);
    } else {
      let copied = 0;
      const failedNames: string[] = [];
      for (const n of toProcess) {
        try {
          await opCopy(n.id, targetId);
          copied++;
        } catch {
          failedNames.push(n.name);
        }
      }
      setSelectedIds(new Set());
      refresh();
      if (failedNames.length > 0) {
        showStatusToast(
          `Copied ${copied} of ${toProcess.length}. Failed: ${failedNames.slice(0, 2).join(', ')}`,
          'error',
        );
      }
      return { cancelled: false, processed: copied };
    }

    setSelectedIds(new Set());
    refresh();
    return { cancelled: false, processed: toProcess.length };
  }, [askConflict, setSelectedIds, refresh]);

  // Global Delete/Backspace handler — guarded against inputs and open dialogs
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.isContentEditable) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (selectedIds.size === 0) return;
      if (dialog.type !== 'none' || pendingConflict) return;
      event.preventDefault();
      Promise.all(Array.from(selectedIds).map(id => adapter.getNode(id)))
        .then(results => {
          const nodes = results.filter((n): n is Node => Boolean(n));
          if (nodes.length > 0) {
            setDialog({ type: 'delete', nodes });
          }
        })
        .catch(() => {});
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIds, dialog.type, pendingConflict]);

  const handleCreateFolder = async (name: string) => {
    await opCreateFolder(currentFolderId, name);
    setDialog({ type: 'none' });
    refresh();
    showStatusToast(`Created folder "${name}"`, 'success');
  };

  const handleRename = async (name: string) => {
    if (dialog.type !== 'rename') return;
    await opRename(dialog.node.id, name);
    setDialog({ type: 'none' });
    refresh();
    showStatusToast(`Renamed to "${name}"`, 'success');
  };

  const openMoveDialog = async (nodes: Node[]) => {
    try {
      const all = await adapter.listAll(false);
      const excluded = new Set<string>();
      for (const node of nodes) {
        if (node.kind === 'folder') {
          for (const id of descendantIds(all, node.id)) excluded.add(id);
        }
      }
      setMoveExcludeIds(excluded);
      setDialog({ type: 'move', nodes });
    } catch (e) {
      showStatusToast(formatErrorMessage(e), 'error');
    }
  };

  const handleMove = async (targetId: string | null) => {
    if (dialog.type !== 'move') return;
    const nodes = dialog.nodes;
    setDialog({ type: 'none' });
    await runExclusive(async () => {
      try {
        const res = await executeWithConflicts('move', nodes, targetId);
        if (!res.cancelled && res.processed > 0) {
          showStatusToast(`Moved ${res.processed} item${res.processed > 1 ? 's' : ''}`, 'success');
        }
      } catch (e) {
        console.error('Move failed:', e);
        showStatusToast(formatErrorMessage(e), 'error');
      }
    });
  };

  const handleCopy = async (targetId: string | null) => {
    if (dialog.type !== 'copy') return;
    const nodes = dialog.nodes;
    setDialog({ type: 'none' });
    await runExclusive(async () => {
      try {
        const res = await executeWithConflicts('copy', nodes, targetId);
        if (!res.cancelled && res.processed > 0) {
          showStatusToast(`Copied ${res.processed} item${res.processed > 1 ? 's' : ''}`, 'success');
        }
      } catch (e) {
        console.error('Copy failed:', e);
        showStatusToast(formatErrorMessage(e), 'error');
      }
    });
  };

  const handlePaste = async () => {
    if (!clipboard || clipboard.nodes.length === 0) return;
    await runExclusive(async () => {
      const results = await Promise.all(clipboard.nodes.map(n => adapter.getNode(n.id)));
      const validNodes = results.filter((n): n is Node => Boolean(n && n.trashedAt === null));
      if (validNodes.length === 0) {
        setClipboard(null);
        showStatusToast('Clipboard items are no longer available.', 'error');
        return;
      }
      try {
        const mode = clipboard.mode === 'cut' ? 'move' : 'copy';
        const res = await executeWithConflicts(mode, validNodes, currentFolderId);
        if (res.cancelled) {
          showStatusToast('Paste cancelled. Clipboard kept.', 'info');
          return;
        }
        if (clipboard.mode === 'cut' && res.processed > 0) {
          setClipboard(null);
        }
        if (res.processed > 0) {
          showStatusToast(
            `${mode === 'move' ? 'Moved' : 'Copied'} ${res.processed} item${res.processed > 1 ? 's' : ''} here`,
            'success',
          );
        }
      } catch (e) {
        console.error('Paste failed:', e);
        showStatusToast(formatErrorMessage(e), 'error');
      }
    });
  };

  const handleDelete = async () => {
    if (dialog.type !== 'delete') return;
    const nodes = dialog.nodes;
    const ids = nodes.map(n => n.id);
    if (nodes.length >= 20) {
      await opBulkTrash(nodes);
    } else {
      await opTrash(ids);
    }
    setDialog({ type: 'none' });
    setSelectedIds(new Set());
    refresh();
    showStatusToast(`Moved ${nodes.length} item${nodes.length > 1 ? 's' : ''} to Trash`, 'success');
  };

  const handleRestore = async (nodes: Node[]) => {
    await runExclusive(async () => {
      try {
        await opRestore(nodes.map(n => n.id));
        setSelectedIds(new Set());
        refresh();
        showStatusToast(`Restored ${nodes.length} item${nodes.length > 1 ? 's' : ''}`, 'success');
      } catch (e) {
        showStatusToast(formatErrorMessage(e), 'error');
      }
    });
  };

  const handlePermanentDelete = async () => {
    if (dialog.type !== 'permanent-delete') return;
    const nodes = dialog.nodes;
    await opPermanentDelete(nodes.map(n => n.id));
    setDialog({ type: 'none' });
    setSelectedIds(new Set());
    refresh();
    showStatusToast(`Permanently deleted ${nodes.length} item${nodes.length > 1 ? 's' : ''}`, 'success');
  };

  const handleImport = async (files?: FileList) => {
    if (!files || files.length === 0) {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.onchange = () => {
        if (input.files && input.files.length > 0) {
          void handleImport(input.files);
        }
      };
      input.click();
      return;
    }
    await runExclusive(async () => {
      try {
        await opImport(currentFolderId, files);
        refresh();
        showStatusToast(`Imported ${files.length} file${files.length > 1 ? 's' : ''}`, 'success');
      } catch (e) {
        showStatusToast(formatErrorMessage(e), 'error');
      }
    });
  };

  const handleExtract = async (
    _info: ArchiveInfo,
    node: Node,
    entries: ArchiveEntry[],
    destMode: string,
  ) => {
    await runExclusive(async () => {
      try {
        await opExtract(node, entries, destMode as 'new-folder' | 'here', currentFolderId);
        refresh();
        showStatusToast(`Extracted "${node.name}"`, 'success');
      } catch (e) {
        console.error('Extraction failed:', e);
        showStatusToast(formatErrorMessage(e), 'error');
      }
    });
  };

  const handleCompress = async (name: string, level: 0 | 6 | 9) => {
    if (dialog.type !== 'compress') return;
    const nodes = dialog.nodes;
    await runExclusive(async () => {
      try {
        await opCompress(nodes, name, level, currentFolderId);
        setDialog({ type: 'none' });
        setSelectedIds(new Set());
        refresh();
        showStatusToast(`Created archive "${name}"`, 'success');
      } catch (e) {
        console.error('Compression failed:', e);
        showStatusToast(formatErrorMessage(e), 'error');
        setDialog({ type: 'none' });
      }
    });
  };

  const handleContextMenu = async (node: Node, x: number, y: number) => {
    if (!selectedIds.has(node.id)) {
      setSelectedIds(new Set([node.id]));
      setContextNodes([node]);
    } else {
      try {
        const results = await Promise.all(Array.from(selectedIds).map(id => adapter.getNode(id)));
        const nodes = results.filter((n): n is Node => Boolean(n));
        setContextNodes(nodes.length > 0 ? nodes : [node]);
      } catch {
        setContextNodes([node]);
      }
    }
    setDialog({ type: 'context-menu', node, x, y });
  };

  const handleOpenFolderSpatial = (id: string) => {
    const origin = captureNodeSpatialOrigin(id, 'folder');
    setCurrentFolder(id, origin);
  };

  const handleToggleFavorites = async (nodes: Node[]) => {
    await runExclusive(async () => {
      try {
        if (nodes.length >= 20) {
          await opBulkFavorite(nodes);
        } else {
          for (const n of nodes) await opToggleFavorite(n.id);
        }
        setSelectedIds(new Set());
        refresh();
        showStatusToast(
          nodes.length === 1
            ? (nodes[0].favorite ? 'Removed from Favorites' : 'Added to Favorites')
            : `Updated favorites for ${nodes.length} items`,
          'success',
        );
      } catch (e) {
        showStatusToast(formatErrorMessage(e), 'error');
      }
    });
  };

  const handleSetClipboard = (mode: 'copy' | 'cut', nodes: Node[]) => {
    setClipboard({ mode, nodes });
    showStatusToast(
      mode === 'cut'
        ? `Cut ${nodes.length} item${nodes.length > 1 ? 's' : ''} — open a folder and paste`
        : `Copied ${nodes.length} item${nodes.length > 1 ? 's' : ''} to clipboard`,
      'info',
    );
  };

  const sortOptions: { key: typeof sortKey; label: string }[] = [
    { key: 'name', label: 'Name' },
    { key: 'size', label: 'Size' },
    { key: 'type', label: 'Type' },
    { key: 'modifiedAt', label: 'Modified' },
  ];

  return (
    <div className="browser-view">
      {/* Top bar */}
      <header className="topbar">
        <button
          type="button"
          className="icon-btn"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setSidebarOpen(!sidebarOpen, { x: r.left, y: r.top, width: r.width, height: r.height, kind: 'drawer' });
          }}
          aria-label="Toggle navigation menu"
        >
          <IconMenu size={20} />
        </button>
        <div className="topbar-nav">
          <button type="button" className="icon-btn" disabled={historyIndex <= 0} onClick={navigateBack} aria-label="Go back">
            <IconChevronLeft size={18} />
          </button>
          <button type="button" className="icon-btn" disabled={historyIndex >= history.length - 1} onClick={navigateForward} aria-label="Go forward">
            <IconChevronRight size={18} />
          </button>
        </div>
        <div className="topbar-search" style={{ position: 'relative' }}>
          <input
            type="text"
            aria-label="Search files"
            placeholder="Search files…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="icon-btn search-clear-btn"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
            >
              <IconX size={14} />
            </button>
          )}
        </div>
        <div className="topbar-actions">
          {clipboard && clipboard.nodes.length > 0 && activeFilter !== 'trash' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              title={`Paste ${clipboard.nodes.length} ${clipboard.mode === 'cut' ? 'moved' : 'copied'} item(s)`}
              aria-label={`Paste ${clipboard.nodes.length} items`}
              onClick={() => void handlePaste()}
            >
              <IconClipboard size={15} />
              <span className="hide-mobile">{busy ? 'Pasting…' : `Paste (${clipboard.nodes.length})`}</span>
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={() => setViewMode(viewMode === 'grid' ? 'list' : 'grid')}
            title={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
            aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
          >
            {viewMode === 'grid' ? <IconList size={18} /> : <IconGrid size={18} />}
          </button>
          <select
            className="sort-select"
            aria-label="Sort files by"
            value={sortKey}
            onChange={e => setSort(e.target.value as typeof sortKey, sortDir)}
          >
            {sortOptions.map(o => <option key={o.key} value={o.key}>Sort: {o.label}</option>)}
          </select>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSort(sortKey, sortDir === 'asc' ? 'desc' : 'asc')}
            title={sortDir === 'asc' ? 'Ascending — click for descending' : 'Descending — click for ascending'}
            aria-label={sortDir === 'asc' ? 'Sort ascending' : 'Sort descending'}
          >
            {sortDir === 'asc' ? '↑' : '↓'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            aria-label="New folder"
            disabled={busy}
            onClick={() => setDialog({ type: 'new-folder' })}
          >
            <IconPlus size={16} /> <span className="hide-mobile">New Folder</span>
          </button>
          <label className="btn btn-secondary btn-sm" aria-label="Import files">
            <IconUpload size={16} /> <span className="hide-mobile">Import</span>
            <input
              type="file"
              multiple
              hidden
              disabled={busy}
              onChange={e => { if (e.target.files) { void handleImport(e.target.files); e.target.value = ''; } }}
            />
          </label>
        </div>
      </header>

      {/* File browser */}
      <FileBrowser
        onContextMenu={handleContextMenu}
        onOpenFolder={handleOpenFolderSpatial}
        onCreateFolder={() => setDialog({ type: 'new-folder' })}
        onImport={handleImport}
        onPaste={clipboard && clipboard.nodes.length > 0 && activeFilter !== 'trash' ? () => void handlePaste() : undefined}
        refreshKey={refreshKey}
      />

      {/* Contextual action toolbar (single & multi-selection) */}
      <SelectionToolbar
        selectedNodes={selectedNodeObjects}
        isTrash={activeFilter === 'trash'}
        hasClipboard={Boolean(clipboard && clipboard.nodes.length > 0)}
        busy={busy}
        onOpen={(node, origin) => {
          if (node.kind === 'folder') {
            setCurrentFolder(node.id, origin);
          } else {
            setInspectorId(node.id, origin);
          }
        }}
        onCopy={(nodes) => handleSetClipboard('copy', nodes)}
        onCut={(nodes) => handleSetClipboard('cut', nodes)}
        onPaste={() => void handlePaste()}
        onMove={(nodes) => { void openMoveDialog(nodes); }}
        onRename={(node) => setDialog({ type: 'rename', node })}
        onToggleFavorite={(nodes) => { void handleToggleFavorites(nodes); }}
        onDetails={(node, origin) => setInspectorId(node.id, origin)}
        onTrash={(nodes) => setDialog({ type: 'delete', nodes })}
        onRestore={(nodes) => { void handleRestore(nodes); }}
        onPermanentDelete={(nodes) => setDialog({ type: 'permanent-delete', nodes })}
        onClear={() => resetSelection()}
      />

      {/* Inspector */}
      <Inspector
        onRename={node => setDialog({ type: 'rename', node })}
        onDelete={nodes => setDialog({ type: 'delete', nodes })}
        refresh={refresh}
        onExtract={handleExtract}
      />

      {/* Dialogs */}
      {pendingConflict && (
        <ConflictDialog
          itemName={pendingConflict.itemName}
          itemKind={pendingConflict.itemKind}
          existingCount={pendingConflict.existingCount}
          remainingConflicts={pendingConflict.remainingConflicts}
          onResolve={resolveConflictUI}
        />
      )}
      {dialog.type === 'context-menu' && (
        <ContextMenu
          node={dialog.node}
          selectedNodes={contextNodes}
          x={dialog.x}
          y={dialog.y}
          onClose={() => setDialog({ type: 'none' })}
          onRename={node => setDialog({ type: 'rename', node })}
          onMove={nodes => { void openMoveDialog(nodes); }}
          onCopy={nodes => setDialog({ type: 'copy', nodes })}
          onDelete={nodes => setDialog({ type: 'delete', nodes })}
          onRestore={nodes => { void handleRestore(nodes); }}
          onPermanentDelete={nodes => setDialog({ type: 'permanent-delete', nodes })}
          refresh={refresh}
        />
      )}
      {dialog.type === 'rename' && (
        <NameDialog
          title="Rename"
          label="New name"
          initialValue={dialog.node.name}
          confirmLabel="Rename"
          onConfirm={handleRename}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
      {dialog.type === 'new-folder' && (
        <NameDialog
          title="New Folder"
          label="Folder name"
          initialValue="Untitled Folder"
          confirmLabel="Create"
          onConfirm={handleCreateFolder}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
      {dialog.type === 'move' && (
        <FolderPicker
          title={`Move ${dialog.nodes.length} item${dialog.nodes.length > 1 ? 's' : ''}`}
          confirmLabel="Move Here"
          excludeIds={moveExcludeIds}
          onConfirm={handleMove}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
      {dialog.type === 'copy' && (
        <FolderPicker
          title={`Copy ${dialog.nodes.length} item${dialog.nodes.length > 1 ? 's' : ''}`}
          confirmLabel="Copy Here"
          onConfirm={handleCopy}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
      {dialog.type === 'delete' && (
        <ConfirmDialog
          title="Move to Trash"
          message={`Move ${dialog.nodes.length} item${dialog.nodes.length > 1 ? 's' : ''} to trash? You can restore them later.`}
          confirmLabel="Move to Trash"
          onConfirm={handleDelete}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
      {dialog.type === 'permanent-delete' && (
        <ConfirmDialog
          title="Delete permanently?"
          message={`${dialog.nodes.map(n => n.name).join(', ')} — This cannot be undone.`}
          confirmLabel="Delete permanently"
          danger
          onConfirm={handlePermanentDelete}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
      {dialog.type === 'compress' && (
        <CompressDialog
          selectedNodes={dialog.nodes}
          onCompress={handleCompress}
          onClose={() => setDialog({ type: 'none' })}
        />
      )}
    </div>
  );
}
