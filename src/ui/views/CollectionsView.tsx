import { useEffect, useState } from 'react';
import { useAppStore } from '../../core/store/state';
import { listViews, deleteView } from '../../core/fs/operations';
import { adapter } from '../../core/fs/adapter';
import type { SavedSearch, SavedView } from '../../types';
import {
  IconClock,
  IconStar,
  IconTag,
  IconSearch,
  IconFolder,
  IconTrash,
} from '../components/Icons';

export function CollectionsView() {
  const { setActiveFilter, setCurrentFolder, setSearchQuery, setSort, setViewMode } = useAppStore();
  const [views, setViews] = useState<SavedView[]>([]);
  const [searches, setSearches] = useState<SavedSearch[]>([]);

  const reload = () => {
    void listViews().then(setViews).catch(() => {});
    void adapter.listSavedSearches().then(setSearches).catch(() => {});
  };

  useEffect(() => {
    reload();
  }, []);

  const applyView = (v: SavedView) => {
    if (v.filter === 'folder') {
      setActiveFilter('files');
      setCurrentFolder(v.folderId);
    } else {
      setActiveFilter(v.filter);
    }
    setSearchQuery(v.query);
    setSort(v.sortKey, v.sortDir);
    setViewMode(v.viewMode);
  };

  const removeView = async (id: string) => {
    await deleteView(id);
    reload();
  };

  const applySearch = (s: SavedSearch) => {
    setActiveFilter('all');
    setSearchQuery(s.query);
  };

  return (
    <div className="hub-view">
      <div className="hub-header">
        <h1>Collections</h1>
        <p>Quick access to recent activity, favorites, file categories, and saved views.</p>
      </div>

      <div className="hub-section">
        <div className="hub-section-title">Smart Collections</div>
        <div className="hub-grid">
          <button className="hub-card" onClick={() => setActiveFilter('recent')}>
            <div className="hub-card-icon"><IconClock size={18} /></div>
            <div className="hub-card-title">Recent</div>
            <div className="hub-card-desc">Files you opened or modified most recently.</div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('favorites')}>
            <div className="hub-card-icon"><IconStar size={18} /></div>
            <div className="hub-card-title">Favorites</div>
            <div className="hub-card-desc">Starred files and folders pinned for fast access.</div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('categories')}>
            <div className="hub-card-icon"><IconTag size={18} /></div>
            <div className="hub-card-title">Categories</div>
            <div className="hub-card-desc">Browse by documents, media, archives, and more.</div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('saved-searches')}>
            <div className="hub-card-icon"><IconSearch size={18} /></div>
            <div className="hub-card-title">Saved Searches</div>
            <div className="hub-card-desc">Reusable queries for recurring file lookups.</div>
          </button>
        </div>
      </div>

      {views.length > 0 && (
        <div className="hub-section">
          <div className="hub-section-title">Saved Views</div>
          <div className="hub-grid">
            {views.map(v => (
              <div key={v.id} className="hub-card" style={{ cursor: 'pointer' }} onClick={() => applyView(v)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div className="hub-card-icon"><IconFolder size={18} /></div>
                  <button
                    className="icon-btn"
                    title="Delete view"
                    onClick={e => { e.stopPropagation(); void removeView(v.id); }}
                  >
                    <IconTrash size={14} />
                  </button>
                </div>
                <div className="hub-card-title">{v.name}</div>
                <div className="hub-card-desc">{v.viewMode} · sort by {v.sortKey}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {searches.length > 0 && (
        <div className="hub-section">
          <div className="hub-section-title">Recent Saved Searches</div>
          <div className="vault-list">
            {searches.slice(0, 6).map(s => (
              <button
                key={s.id}
                className="vault-item"
                style={{ cursor: 'pointer', textAlign: 'left', width: '100%' }}
                onClick={() => applySearch(s)}
              >
                <div className="vault-item-main">
                  <IconSearch size={16} />
                  <div>
                    <div className="vault-item-name">{s.name}</div>
                    <div className="vault-item-meta">{s.query}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
