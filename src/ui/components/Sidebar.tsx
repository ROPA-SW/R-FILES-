import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../../core/store/state';
import { adapter } from '../../core/fs/adapter';
import { formatSize } from '../../core/utils/format';
import type { FilterKey } from '../../types';
import {
  IconHome,
  IconFolder,
  IconClock,
  IconStar,
  IconTrash,
  IconLayers,
  IconWrench,
  IconActivity,
  IconFlask,
  IconSettings,
  IconHardDrive,
  IconX,
} from './Icons';

interface SidebarProps {
  onNavigate: (filter: FilterKey) => void;
}

const PRIMARY_ITEMS: { key: FilterKey; label: string; icon: React.ReactNode; matchKeys?: FilterKey[] }[] = [
  { key: 'home', label: 'Home', icon: <IconHome size={18} /> },
  { key: 'files', label: 'Files', icon: <IconFolder size={18} />, matchKeys: ['files', 'all'] },
  { key: 'recent', label: 'Recent', icon: <IconClock size={18} /> },
  { key: 'favorites', label: 'Favorites', icon: <IconStar size={18} /> },
  { key: 'trash', label: 'Trash', icon: <IconTrash size={18} /> },
  { key: 'categories', label: 'Categories', icon: <IconLayers size={18} /> },
];

const SECONDARY_ITEMS: { key: FilterKey; label: string; icon: React.ReactNode; badge?: string }[] = [
  { key: 'tools', label: 'Tools', icon: <IconWrench size={18} /> },
  { key: 'activity', label: 'Activity / Tasks', icon: <IconActivity size={18} /> },
  { key: 'lab', label: 'Safe Folder', icon: <IconFlask size={18} />, badge: 'Exp' },
  { key: 'settings', label: 'Settings', icon: <IconSettings size={18} /> },
];

export function Sidebar({ onNavigate }: SidebarProps) {
  const { activeFilter, sidebarOpen, setSidebarOpen, spatialOrigin } = useAppStore();
  const [storage, setStorage] = useState<{ used: number; quota: number | null }>({ used: 0, quota: null });
  const [storageStatus, setStorageStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;

  useEffect(() => {
    if (!sidebarOpen) return;
    let alive = true;
    setStorageStatus('loading');
    adapter.getStorageStats()
      .then(s => {
        if (!alive) return;
        const est = s.browserEstimate;
        setStorage({
          used: est ? est.usage : s.used,
          quota: est?.quota ?? s.total ?? null,
        });
        setStorageStatus('ready');
      })
      .catch(() => {
        if (alive) setStorageStatus('error');
      });
    return () => { alive = false; };
  }, [sidebarOpen]);

  useEffect(() => {
    if (!sidebarOpen) {
      // Restore focus to opener when mobile drawer closes
      if (openerRef.current && typeof openerRef.current.focus === 'function') {
        openerRef.current.focus();
        openerRef.current = null;
      }
      return;
    }
    if (isMobileViewport && typeof document !== 'undefined') {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // Move focus inside the drawer for keyboard/screen-reader accessibility
      requestAnimationFrame(() => closeBtnRef.current?.focus());
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen, setSidebarOpen, isMobileViewport]);

  if (!sidebarOpen) return null;

  const handleNav = (key: FilterKey) => {
    onNavigate(key);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const pct =
    storageStatus === 'ready' && storage.quota && storage.quota > 0
      ? Math.min(100, Math.round((storage.used / storage.quota) * 100))
      : null;

  const originStyle =
    spatialOrigin && spatialOrigin.kind === 'drawer'
      ? {
          transformOrigin: `${Math.max(0, Math.round(spatialOrigin.x + spatialOrigin.width / 2))}px ${Math.max(0, Math.round(spatialOrigin.y + spatialOrigin.height / 2))}px`,
        }
      : undefined;

  return (
    <>
      <div
        className="sidebar-backdrop"
        aria-hidden="true"
        onClick={() => setSidebarOpen(false)}
      />
      <aside
        className="sidebar open drawer-spatial"
        style={originStyle}
        role={isMobileViewport ? 'dialog' : 'navigation'}
        aria-modal={isMobileViewport ? true : undefined}
        aria-label="Workspace navigation"
      >
        <div className="sidebar-header">
          <div className="brand">
            <span className="brand-dot" />
            <span className="brand-name">R-FILES</span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="sidebar-icon-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            <IconX size={16} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Primary sections">
          <div className="sidebar-section-label">Workspace</div>
          {PRIMARY_ITEMS.map(item => {
            const isActive = item.matchKeys
              ? item.matchKeys.includes(activeFilter)
              : activeFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`sidebar-nav-item ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleNav(item.key)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="sidebar-section-label">More</div>
          {SECONDARY_ITEMS.map(item => {
            const isActive = activeFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`sidebar-nav-item ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleNav(item.key)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge && <span className="sidebar-badge">{item.badge}</span>}
              </button>
            );
          })}
        </nav>

        <button type="button" className="sidebar-storage" onClick={() => handleNav('storage')}>
          <div className="sidebar-storage-top">
            <IconHardDrive size={15} />
            <span>Internal Storage</span>
            {pct !== null && <span className="sidebar-storage-pct">{pct}%</span>}
          </div>
          <div className="sidebar-storage-bar">
            <div className="sidebar-storage-fill" style={{ width: `${pct ?? 0}%` }} />
          </div>
          <div className="sidebar-storage-sub">
            {storageStatus === 'loading'
              ? 'Calculating…'
              : storageStatus === 'error'
                ? 'Storage details unavailable'
                : storage.quota && storage.quota > 0
                  ? `${formatSize(storage.used)} / ${formatSize(storage.quota)}`
                  : `${formatSize(storage.used)} used`}
          </div>
        </button>
      </aside>
    </>
  );
}
