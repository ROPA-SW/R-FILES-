import type { Node, ViewMode } from '../../types';
import { getFileIcon, IconStarFilled } from './Icons';
import { formatSize, formatDate } from '../../core/utils/format';

interface FileCardProps {
  node: Node;
  viewMode: ViewMode;
  selected: boolean;
  focused: boolean;
  showExtensions: boolean;
  isTouch: boolean;
  showCheckbox: boolean;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onToggleCheckbox: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: (e: React.TouchEvent) => void;
  onTouchCancel: () => void;
}

function displayName(node: Node, showExtensions: boolean): string {
  if (node.kind === 'folder' || showExtensions || !node.ext) return node.name;
  const idx = node.name.lastIndexOf('.');
  return idx > 0 ? node.name.slice(0, idx) : node.name;
}

export function FileCard({
  node,
  viewMode,
  selected,
  focused,
  showExtensions,
  isTouch,
  showCheckbox,
  onClick,
  onDoubleClick,
  onToggleCheckbox,
  onContextMenu,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
}: FileCardProps) {
  const label = displayName(node, showExtensions);
  const className = `${viewMode === 'list' ? 'file-row' : 'file-card'} ${selected ? 'selected' : ''} ${focused ? 'focused' : ''}`;

  if (viewMode === 'list') {
    return (
      <div
        className={className}
        data-node-id={node.id}
        role="row"
        aria-selected={selected}
        tabIndex={focused ? 0 : -1}
        onClick={onClick}
        onDoubleClick={isTouch ? undefined : onDoubleClick}
        onContextMenu={onContextMenu}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
      >
        <div className="file-row-check">
          {showCheckbox && (
            <input
              type="checkbox"
              checked={selected}
              aria-label={`Select ${node.name}`}
              onClick={e => e.stopPropagation()}
              onChange={onToggleCheckbox}
            />
          )}
        </div>
        <div className="file-row-name">
          {getFileIcon(node.ext, node.kind, 18)}
          <span className="file-name-text" title={node.name}>{label}</span>
          {node.favorite && <IconStarFilled size={13} className="fav-star" />}
        </div>
        <div className="file-row-size">{node.kind === 'folder' ? '—' : formatSize(node.size)}</div>
        <div className="file-row-type">{node.kind === 'folder' ? 'Folder' : node.ext.toUpperCase() || 'File'}</div>
        <div className="file-row-date">{formatDate(node.modifiedAt)}</div>
      </div>
    );
  }

  return (
    <div
      className={className}
      data-node-id={node.id}
      role="gridcell"
      aria-selected={selected}
      tabIndex={focused ? 0 : -1}
      onClick={onClick}
      onDoubleClick={isTouch ? undefined : onDoubleClick}
      onContextMenu={onContextMenu}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchCancel}
    >
      <div className="file-card-top">
        {showCheckbox ? (
          <input
            type="checkbox"
            className="card-check"
            checked={selected}
            aria-label={`Select ${node.name}`}
            onClick={e => e.stopPropagation()}
            onChange={onToggleCheckbox}
          />
        ) : <span />}
        {node.favorite && <IconStarFilled size={14} className="fav-star" />}
      </div>
      <div className="file-card-icon">{getFileIcon(node.ext, node.kind, 38)}</div>
      <div className="file-card-name" title={node.name}>{label}</div>
      <div className="file-card-meta">
        {node.kind === 'folder' ? 'Folder' : formatSize(node.size)}
      </div>
    </div>
  );
}
