import type { Node, SpatialOrigin } from '../../types';
import { captureNodeSpatialOrigin } from '../utils/dom';
import {
  IconEye,
  IconFolder,
  IconCopy,
  IconMove,
  IconEdit,
  IconStar,
  IconStarFilled,
  IconInfo,
  IconTrash,
  IconRotateCcw,
  IconX,
  IconClipboard,
} from './Icons';

interface SelectionToolbarProps {
  selectedNodes: Node[];
  isTrash: boolean;
  hasClipboard: boolean;
  busy?: boolean;
  onOpen: (node: Node, origin: SpatialOrigin | null) => void;
  onCopy: (nodes: Node[]) => void;
  onCut: (nodes: Node[]) => void;
  onPaste: () => void;
  onMove: (nodes: Node[]) => void;
  onRename: (node: Node) => void;
  onToggleFavorite: (nodes: Node[]) => void;
  onDetails: (node: Node, origin: SpatialOrigin | null) => void;
  onTrash: (nodes: Node[]) => void;
  onRestore: (nodes: Node[]) => void;
  onPermanentDelete: (nodes: Node[]) => void;
  onClear: () => void;
}

export function SelectionToolbar({
  selectedNodes,
  isTrash,
  hasClipboard,
  busy = false,
  onOpen,
  onCopy,
  onCut,
  onPaste,
  onMove,
  onRename,
  onToggleFavorite,
  onDetails,
  onTrash,
  onRestore,
  onPermanentDelete,
  onClear,
}: SelectionToolbarProps) {
  if (selectedNodes.length === 0) return null;

  const isSingle = selectedNodes.length === 1;
  const first = selectedNodes[0];
  const allFavorites = selectedNodes.every(n => n.favorite);

  return (
    <aside
      className="selection-toolbar"
      role="toolbar"
      aria-label={isSingle ? `Actions for ${first.name}` : `Actions for ${selectedNodes.length} selected items`}
    >
      <div className="selection-toolbar-count" title={`${selectedNodes.length} selected`}>
        {selectedNodes.length}
      </div>

      {isSingle && !isTrash && (
        <button
          type="button"
          className="sel-action-btn"
          title="Open"
          aria-label="Open"
          disabled={busy}
          onClick={(e) => onOpen(first, captureNodeSpatialOrigin(first.id, first.kind === 'folder' ? 'folder' : 'details', e.currentTarget))}
        >
          {first.kind === 'folder' ? <IconFolder size={18} /> : <IconEye size={18} />}
        </button>
      )}

      {!isTrash && (
        <>
          <button type="button" className="sel-action-btn" title="Copy" aria-label="Copy" disabled={busy} onClick={() => onCopy(selectedNodes)}>
            <IconCopy size={18} />
          </button>
          <button type="button" className="sel-action-btn" title="Cut" aria-label="Cut" disabled={busy} onClick={() => onCut(selectedNodes)}>
            <IconMove size={18} />
          </button>
          {hasClipboard && (!isSingle || first.kind === 'folder') && (
            <button type="button" className="sel-action-btn" title="Paste into current folder" aria-label="Paste into current folder" disabled={busy} onClick={onPaste}>
              <IconClipboard size={18} />
            </button>
          )}
          <button type="button" className="sel-action-btn" title="Move to…" aria-label="Move to" disabled={busy} onClick={() => onMove(selectedNodes)}>
            <IconFolder size={18} />
          </button>
          {isSingle && (
            <button type="button" className="sel-action-btn" title="Rename" aria-label="Rename" disabled={busy} onClick={() => onRename(first)}>
              <IconEdit size={18} />
            </button>
          )}
          <button
            type="button"
            className="sel-action-btn"
            title={allFavorites ? 'Unfavorite' : 'Favorite'}
            aria-label={allFavorites ? 'Unfavorite' : 'Favorite'}
            disabled={busy}
            onClick={() => onToggleFavorite(selectedNodes)}
          >
            {allFavorites ? <IconStarFilled size={18} /> : <IconStar size={18} />}
          </button>
          {isSingle && (
            <button
              type="button"
              className="sel-action-btn"
              title="Details"
              aria-label="Details"
              disabled={busy}
              onClick={(e) => onDetails(first, captureNodeSpatialOrigin(first.id, 'details', e.currentTarget))}
            >
              <IconInfo size={18} />
            </button>
          )}
          <button
            type="button"
            className="sel-action-btn danger"
            title="Move to trash"
            aria-label="Move to trash"
            disabled={busy}
            onClick={() => onTrash(selectedNodes)}
          >
            <IconTrash size={18} />
          </button>
        </>
      )}

      {isTrash && (
        <>
          <button type="button" className="sel-action-btn" title="Restore" aria-label="Restore" disabled={busy} onClick={() => onRestore(selectedNodes)}>
            <IconRotateCcw size={18} />
          </button>
          <button
            type="button"
            className="sel-action-btn danger"
            title="Delete permanently"
            aria-label="Delete permanently"
            disabled={busy}
            onClick={() => onPermanentDelete(selectedNodes)}
          >
            <IconTrash size={18} />
          </button>
        </>
      )}

      <button type="button" className="sel-action-btn" title="Clear selection" aria-label="Clear selection" onClick={onClear}>
        <IconX size={18} />
      </button>
    </aside>
  );
}
