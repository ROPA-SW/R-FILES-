import { useEffect, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import { useAppStore } from '../../core/store/state';
import type { Node } from '../../types';
import { IconChevronRight } from './Icons';

const BREADCRUMB_FILTERS = new Set(['files', 'all', 'home']);

export function Breadcrumbs() {
  const { currentFolderId, setCurrentFolder, activeFilter } = useAppStore();
  const [crumbs, setCrumbs] = useState<Node[]>([]);

  const visible = BREADCRUMB_FILTERS.has(activeFilter);

  useEffect(() => {
    if (!visible || !currentFolderId) {
      setCrumbs([]);
      return;
    }
    let alive = true;
    adapter.getBreadcrumbs(currentFolderId)
      .then(res => {
        if (alive) setCrumbs(res);
      })
      .catch(() => {
        if (alive) setCrumbs([]);
      });
    return () => { alive = false; };
  }, [currentFolderId, visible]);

  if (!visible) return null;

  const filterLabels: Record<string, string> = {
    home: 'Home',
    files: 'Internal Storage',
    settings: 'Settings',
    all: 'All Files',
    recent: 'Recent',
    favorites: 'Favorites',
    large: 'Large Files',
    duplicates: 'Duplicates',
    archives: 'Archives',
    trash: 'Trash',
    categories: 'Categories',
    'saved-searches': 'Saved Searches',
  };

  return (
    <nav className="breadcrumbs" aria-label="Folder path">
      <button
        type="button"
        className={`crumb ${crumbs.length === 0 ? 'current' : ''}`}
        aria-current={crumbs.length === 0 ? 'page' : undefined}
        onClick={() => setCurrentFolder(null)}
      >
        {filterLabels[activeFilter] ?? 'Files'}
      </button>
      {crumbs.map((crumb, i) => {
        const isCurrent = i === crumbs.length - 1;
        return (
          <span key={crumb.id} className="crumb-segment">
            <span aria-hidden="true" className="crumb-sep"><IconChevronRight size={14} /></span>
            <button
              type="button"
              className={`crumb ${isCurrent ? 'current' : ''}`}
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => setCurrentFolder(crumb.id)}
            >
              {crumb.name}
            </button>
          </span>
        );
      })}
    </nav>
  );
}
