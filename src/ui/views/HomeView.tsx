import { useEffect, useState, useCallback, useRef } from 'react';
import { adapter } from '../../core/fs/adapter';
import { useAppStore } from '../../core/store/state';
import type { FilterKey, Node, SpatialOrigin } from '../../types';
import { formatSize, formatRelativeTime } from '../../core/utils/format';
import { opToggleFavorite, opTrash } from '../../core/fs/operations';
import { FilePreview } from '../components/FilePreview';
import { ConfirmDialog } from '../components/Modals';
import { showStatusToast } from '../components/UndoToast';
import { captureSpatialOrigin } from '../utils/dom';
import {
  IconMenu,
  IconTrash,
  IconStar,
  IconStarFilled,
  IconClock,
  IconHardDrive,
  IconChevronRight,
  IconDownload,
  IconVideo,
  IconImage,
  IconFileText,
  IconMoreVertical,
  IconShare,
  IconInfo,
  IconSdCard,
  IconCloud,
  IconZap,
  IconAlertTriangle,
  IconRefresh,
} from '../components/Icons';

interface HomeViewProps {
  onNavigate: (filter: FilterKey, options?: { keepFolder?: boolean; origin?: SpatialOrigin | null }) => void;
  onOpenDrawer: (origin?: SpatialOrigin | null) => void;
}

const HOME_RECENT_LIMIT = 12;

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v']);
const DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'csv', 'xls', 'xlsx', 'ppt', 'pptx']);

interface CategoryCounts {
  downloads: number;
  videos: number;
  images: number;
  documents: number;
}

interface ItemMenuState {
  node: Node;
  top: number;
  left: number;
  origin: SpatialOrigin | null;
}

function shortRelative(ts: number): string {
  return formatRelativeTime(ts)
    .replace(' minutes ago', 'm ago')
    .replace(' minute ago', 'm ago')
    .replace(' hours ago', 'h ago')
    .replace(' hour ago', 'h ago')
    .replace(' days ago', 'd ago')
    .replace('Yesterday', '1d ago');
}

export function HomeView({ onNavigate, onOpenDrawer }: HomeViewProps) {
  const { setInspectorId, setCurrentFolder, setSearchQuery } = useAppStore();
  const [recentItems, setRecentItems] = useState<Node[]>([]);
  const [counts, setCounts] = useState<CategoryCounts>({
    downloads: 0,
    videos: 0,
    images: 0,
    documents: 0,
  });
  const [downloadsFolderId, setDownloadsFolderId] = useState<string | null>(null);
  const [storage, setStorage] = useState<{ used: number; quota: number | null; appUsed: number }>({
    used: 0,
    quota: null,
    appUsed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [itemMenu, setItemMenu] = useState<ItemMenuState | null>(null);
  const [trashTarget, setTrashTarget] = useState<Node | null>(null);
  const [favBusyId, setFavBusyId] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);

  const loadHomeData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [recent, stats, allNodes] = await Promise.all([
        adapter.getRecent(HOME_RECENT_LIMIT),
        adapter.getStorageStats(),
        adapter.listAll(false),
      ]);

      setRecentItems(recent.slice(0, HOME_RECENT_LIMIT));

      const browserEst = stats.browserEstimate;
      setStorage({
        used: browserEst ? browserEst.usage : stats.used,
        quota: browserEst?.quota ?? stats.total ?? null,
        appUsed: stats.used,
      });

      const dlFolder = allNodes.find(
        n => n.kind === 'folder' && n.parentId === null && n.name.toLowerCase() === 'downloads',
      );
      setDownloadsFolderId(dlFolder?.id ?? null);

      // O(N) child index instead of O(N * depth) scan
      const childrenByParent = new Map<string | null, Node[]>();
      let videos = 0;
      let images = 0;
      let documents = 0;
      for (const n of allNodes) {
        const list = childrenByParent.get(n.parentId);
        if (list) list.push(n);
        else childrenByParent.set(n.parentId, [n]);
        if (n.kind !== 'file') continue;
        const e = n.ext.toLowerCase();
        if (VIDEO_EXTS.has(e)) videos++;
        else if (IMAGE_EXTS.has(e)) images++;
        else if (DOC_EXTS.has(e)) documents++;
      }

      let downloads = 0;
      if (dlFolder) {
        const stack = [dlFolder.id];
        while (stack.length > 0) {
          const fid = stack.pop()!;
          const kids = childrenByParent.get(fid);
          if (!kids) continue;
          for (const k of kids) {
            if (k.kind === 'folder') stack.push(k.id);
            else downloads++;
          }
        }
      }

      setCounts({ downloads, videos, images, documents });
    } catch (err) {
      console.error('Failed to load Home data:', err);
      setLoadError(err instanceof Error ? err.message : 'Unable to read local storage.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHomeData();
    const onRefresh = () => { void loadHomeData(); };
    window.addEventListener('rfiles:refresh', onRefresh);
    return () => window.removeEventListener('rfiles:refresh', onRefresh);
  }, [loadHomeData]);

  const closeItemMenu = useCallback((restoreFocus = false) => {
    setItemMenu(null);
    if (restoreFocus && menuTriggerRef.current) {
      menuTriggerRef.current.focus();
      menuTriggerRef.current = null;
    }
  }, []);

  // Dismiss item contextual menu on Escape or outside click, and focus first item on open
  useEffect(() => {
    if (!itemMenu) return;
    requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]')?.focus();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeItemMenu(true);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as globalThis.Node;
      if (menuRef.current && !menuRef.current.contains(target) && menuTriggerRef.current !== target && !menuTriggerRef.current?.contains(target)) {
        closeItemMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [itemMenu, closeItemMenu]);

  const usagePercent =
    storage.quota && storage.quota > 0
      ? Math.min(100, Math.max(storage.used > 0 ? 1 : 0, Math.round((storage.used / storage.quota) * 100)))
      : null;

  const handleOpenStorage = (e: React.MouseEvent<HTMLButtonElement>) => {
    const origin = captureSpatialOrigin(e.currentTarget, 'folder');
    onNavigate('files', { origin });
  };

  const handleOpenCategory = (
    cat: 'downloads' | 'videos' | 'images' | 'documents',
    e: React.MouseEvent<HTMLButtonElement>,
  ) => {
    const origin = captureSpatialOrigin(e.currentTarget, 'folder');
    if (cat === 'downloads' && downloadsFolderId) {
      onNavigate('files', { keepFolder: true, origin });
      setCurrentFolder(downloadsFolderId, origin);
      return;
    }
    const queryMap: Record<'downloads' | 'videos' | 'images' | 'documents', string> = {
      downloads: 'downloads',
      videos: 'type:video',
      images: 'type:image',
      documents: 'type:document',
    };
    onNavigate('files', { origin });
    setSearchQuery(queryMap[cat]);
  };

  const openRecentNode = (node: Node, el: HTMLElement | null) => {
    const origin = captureSpatialOrigin(el, node.kind === 'folder' ? 'folder' : 'details', node.id);
    if (node.kind === 'folder') {
      onNavigate('files', { keepFolder: true, origin });
      setCurrentFolder(node.id, origin);
    } else {
      setInspectorId(node.id, origin);
    }
  };

  const handleOpenItemMenu = (node: Node, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    menuTriggerRef.current = btn;
    const r = btn.getBoundingClientRect();
    const cardEl = btn.closest('[data-node-id]') as HTMLElement | null;
    const origin = captureSpatialOrigin(cardEl ?? btn, 'details', node.id);
    const menuWidth = 216;
    const menuHeight = 188;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const left = Math.max(12, Math.min(r.right - menuWidth, vw - menuWidth - 12));
    const top = Math.max(12, Math.min(r.bottom + 6, vh - menuHeight - 84));
    setItemMenu(prev => (prev?.node.id === node.id ? null : { node, top, left, origin }));
  };

  const handleMenuShare = async (node: Node) => {
    closeItemMenu(false);
    try {
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
        showStatusToast('Native sharing is not supported in this browser.', 'info');
        return;
      }
      if (node.contentId && node.origin === 'imported') {
        const blob = await adapter.getContent(node.contentId);
        if (blob && typeof File === 'function') {
          const file = new File([blob], node.name, { type: node.mime || 'application/octet-stream' });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            await navigator.share({ title: node.name, files: [file] });
            return;
          }
        }
      }
      await navigator.share({ title: node.name, text: node.name });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      showStatusToast('Sharing is unavailable for this item.', 'error');
    }
  };

  const handleMenuFavorite = async (node: Node) => {
    if (favBusyId === node.id) return;
    setFavBusyId(node.id);
    closeItemMenu(false);
    try {
      await opToggleFavorite(node.id);
      await loadHomeData();
      showStatusToast(node.favorite ? 'Removed from Favorites' : 'Added to Favorites', 'success');
    } catch {
      showStatusToast('Could not update favorite status.', 'error');
    } finally {
      setFavBusyId(null);
    }
  };

  const handleConfirmTrash = async () => {
    if (!trashTarget) return;
    const target = trashTarget;
    await opTrash([target.id]);
    setTrashTarget(null);
    await loadHomeData();
    showStatusToast(`Moved "${target.name}" to Trash`, 'success');
  };

  return (
    <div className="home-screen" aria-label="R-FILES Home">
      {/* Compact Matte-Glass Header */}
      <header className="home-header home-glass-bar">
        <div className="home-header-left">
          <button
            type="button"
            className="icon-btn home-menu-btn"
            aria-label="Open navigation menu"
            onClick={(e) => onOpenDrawer(captureSpatialOrigin(e.currentTarget, 'drawer'))}
          >
            <IconMenu size={20} />
          </button>
          <span className="home-brand">R-FILES</span>
        </div>
        <div className="home-header-actions">
          <button
            type="button"
            className="icon-btn home-icon-btn"
            aria-label="Open Trash"
            title="Trash"
            onClick={() => onNavigate('trash')}
          >
            <IconTrash size={19} />
          </button>
          <button
            type="button"
            className="icon-btn home-icon-btn"
            aria-label="Open Favorites"
            title="Favorites"
            onClick={() => onNavigate('favorites')}
          >
            <IconStar size={19} />
          </button>
        </div>
      </header>

      <div className="home-body">
        {/* Top 4 Category Shortcuts */}
        <section className="home-categories" aria-label="Categories">
          <button type="button" className="home-cat-card glass-surface" onClick={(e) => handleOpenCategory('downloads', e)}>
            <span className="home-cat-icon cat-blue"><IconDownload size={22} /></span>
            <span className="home-cat-label">Downloads</span>
            <span className="home-cat-count">{loading ? '—' : counts.downloads}</span>
          </button>
          <button type="button" className="home-cat-card glass-surface" onClick={(e) => handleOpenCategory('videos', e)}>
            <span className="home-cat-icon cat-purple"><IconVideo size={22} /></span>
            <span className="home-cat-label">Videos</span>
            <span className="home-cat-count">{loading ? '—' : counts.videos}</span>
          </button>
          <button type="button" className="home-cat-card glass-surface" onClick={(e) => handleOpenCategory('images', e)}>
            <span className="home-cat-icon cat-green"><IconImage size={22} /></span>
            <span className="home-cat-label">Images</span>
            <span className="home-cat-count">{loading ? '—' : counts.images}</span>
          </button>
          <button type="button" className="home-cat-card glass-surface" onClick={(e) => handleOpenCategory('documents', e)}>
            <span className="home-cat-icon cat-doc"><IconFileText size={22} /></span>
            <span className="home-cat-label">Documents</span>
            <span className="home-cat-count">{loading ? '—' : counts.documents}</span>
          </button>
        </section>

        {/* Storage Section: Primary Internal Storage + honest SD Card / Cloud cards */}
        <section className="home-storage-section" aria-label="Storage overview">
          <button type="button" className="home-storage-card glass-surface" onClick={handleOpenStorage}>
            <div className="home-storage-icon-circle">
              <IconHardDrive size={26} />
            </div>
            <div className="home-storage-info">
              <div className="home-storage-row">
                <span className="home-storage-title">Internal Storage</span>
                <span className="home-storage-right">
                  <span className="home-storage-pct">
                    {loading ? '—' : usagePercent !== null ? `${usagePercent}%` : formatSize(storage.appUsed)}
                  </span>
                  <IconChevronRight size={16} className="home-storage-chevron" />
                </span>
              </div>
              <div className="home-storage-sub">
                {loading
                  ? 'Calculating storage…'
                  : storage.quota && storage.quota > 0
                    ? `${formatSize(storage.used)} / ${formatSize(storage.quota)}`
                    : `${formatSize(storage.appUsed)} stored in browser`}
              </div>
              <div
                className="home-storage-bar"
                role="progressbar"
                aria-label="Internal storage usage"
                aria-valuenow={usagePercent ?? 0}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={loading ? 'home-storage-fill skeleton-block' : 'home-storage-fill'}
                  style={{ width: loading ? '35%' : `${usagePercent ?? (storage.appUsed > 0 ? 12 : 0)}%` }}
                />
              </div>
            </div>
          </button>

          <div className="home-storage-secondary-row">
            <button
              type="button"
              className="home-storage-mini glass-surface"
              onClick={() => showStatusToast('SD Card access is not available in this browser environment.', 'info')}
              aria-label="SD Card — Not connected"
            >
              <span className="home-mini-icon"><IconSdCard size={18} /></span>
              <span className="home-mini-meta">
                <span className="home-mini-title">SD Card</span>
                <span className="home-mini-sub">Not available</span>
              </span>
              <IconChevronRight size={14} className="home-storage-chevron" />
            </button>
            <button
              type="button"
              className="home-storage-mini glass-surface"
              onClick={() => showStatusToast('Cloud storage providers are not connected.', 'info')}
              aria-label="Cloud — Not connected"
            >
              <span className="home-mini-icon"><IconCloud size={18} /></span>
              <span className="home-mini-meta">
                <span className="home-mini-title">Cloud</span>
                <span className="home-mini-sub">Not connected</span>
              </span>
              <IconChevronRight size={14} className="home-storage-chevron" />
            </button>
          </div>
        </section>

        {/* Recent Items — Full-Bleed Preview Carousel with 3-Dot Menu */}
        <section className="home-section" aria-label="Recent items">
          <div className="home-section-header">
            <button
              type="button"
              className="home-section-title-btn"
              onClick={() => onNavigate('recent')}
              aria-label="Open all recent items"
            >
              <IconClock size={18} />
              <span>Recent Items</span>
            </button>
            <button type="button" className="home-see-all-pill glass-surface" onClick={() => onNavigate('recent')}>
              <span>See All</span>
              <IconChevronRight size={14} />
            </button>
          </div>

          {loading ? (
            <div className="home-recent-scroll" aria-busy="true" aria-label="Loading recent items">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="home-recent-card-full skeleton-block" aria-hidden="true" />
              ))}
            </div>
          ) : loadError ? (
            <div className="home-empty-card glass-surface" role="alert">
              <IconAlertTriangle size={18} className="text-danger" />
              <span>{loadError}</span>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => void loadHomeData()}>
                <IconRefresh size={14} /> Retry
              </button>
            </div>
          ) : recentItems.length === 0 ? (
            <div className="home-empty-card glass-surface">
              <span>No recent files yet.</span>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => onNavigate('files')}>
                Browse Files
              </button>
            </div>
          ) : (
            <div className="home-recent-scroll" role="list">
              {recentItems.map(item => (
                <div
                  key={item.id}
                  role="listitem"
                  className="home-recent-card-full"
                  data-node-id={item.id}
                  tabIndex={0}
                  onClick={(e) => openRecentNode(item, e.currentTarget)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openRecentNode(item, e.currentTarget);
                    }
                  }}
                >
                  <div className="home-recent-full-media">
                    <FilePreview node={item} size="card" />
                  </div>

                  <button
                    type="button"
                    className="home-recent-more-btn"
                    aria-label={`More actions for ${item.name}`}
                    aria-haspopup="menu"
                    aria-expanded={itemMenu?.node.id === item.id}
                    onClick={(e) => handleOpenItemMenu(item, e)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                      }
                    }}
                  >
                    <IconMoreVertical size={15} />
                  </button>

                  <div className="home-recent-scrim">
                    <span className="home-recent-scrim-name" title={item.name}>{item.name}</span>
                    <span className="home-recent-scrim-time">
                      <IconClock size={11} />
                      <span>{shortRelative(item.accessedAt || item.modifiedAt)}</span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Quick Access */}
        <section className="home-section" aria-label="Quick access">
          <div className="home-section-title-row">
            <IconZap size={16} />
            <h2 className="home-section-title">Quick Access</h2>
          </div>
          <div className="home-quick-grid">
            <button type="button" className="home-quick-pill glass-surface" onClick={() => onNavigate('recent')}>
              <IconClock size={18} />
              <span>Recent</span>
            </button>
            <button type="button" className="home-quick-pill glass-surface" onClick={() => onNavigate('favorites')}>
              <IconStar size={18} />
              <span>Favorites</span>
            </button>
          </div>
        </section>
      </div>

      {/* Exact 4-action Contextual Menu for Recent Item */}
      {itemMenu && (
        <div
          ref={menuRef}
          className="recent-context-menu"
          role="menu"
          aria-label={`Actions for ${itemMenu.node.name}`}
          style={{ top: itemMenu.top, left: itemMenu.left }}
          onClick={e => e.stopPropagation()}
        >
          <button type="button" role="menuitem" onClick={() => void handleMenuShare(itemMenu.node)}>
            <IconShare size={16} />
            <span>Share</span>
          </button>
          <button type="button" role="menuitem" onClick={() => void handleMenuFavorite(itemMenu.node)}>
            {itemMenu.node.favorite ? <IconStarFilled size={16} /> : <IconStar size={16} />}
            <span>{itemMenu.node.favorite ? 'Remove from Favorites' : 'Add to Favorites'}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="danger"
            onClick={() => {
              const target = itemMenu.node;
              closeItemMenu(false);
              setTrashTarget(target);
            }}
          >
            <IconTrash size={16} />
            <span>Move to Trash</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const { node, origin } = itemMenu;
              closeItemMenu(false);
              setInspectorId(node.id, origin);
            }}
          >
            <IconInfo size={16} />
            <span>File Info</span>
          </button>
        </div>
      )}

      {trashTarget && (
        <ConfirmDialog
          title="Move to Trash"
          message={`Move "${trashTarget.name}" to Trash? You can restore it later.`}
          confirmLabel="Move to Trash"
          onConfirm={handleConfirmTrash}
          onClose={() => setTrashTarget(null)}
        />
      )}
    </div>
  );
}
