import { useEffect, useState } from 'react';
import { listViews, deleteView, saveView } from '../../core/fs/operations';
import { useAppStore } from '../../core/store/state';
import type { SavedView } from '../../types';
import { adapter } from '../../core/fs/adapter';
import { IconX, IconPlus, IconAlertTriangle } from '../components/Icons';

export function SavedViewsSection() {
  const [views, setViews] = useState<SavedView[]>([]);
  const [showSave, setShowSave] = useState(false);
  const [newName, setNewName] = useState('');
  const [missingView, setMissingView] = useState<SavedView | null>(null);

  const load = () => listViews().then(setViews);
  useEffect(() => { load(); }, []);

  const handleSave = async () => {
    const s = useAppStore.getState();
    const defaultName = `${s.activeFilter} view`;
    const name = newName.trim() || defaultName;
    await saveView({
      name,
      filter: s.activeFilter,
      folderId: s.currentFolderId,
      query: s.searchQuery,
      sortKey: s.sortKey,
      sortDir: s.sortDir,
      viewMode: s.viewMode,
    });
    setNewName('');
    setShowSave(false);
    load();
  };

  const handleApply = async (view: SavedView) => {
    if (view.folderId) {
      const folder = await adapter.getNode(view.folderId);
      if (!folder) {
        setMissingView(view);
        return;
      }
    }
    useAppStore.setState({
      activeFilter: view.filter === 'folder' ? 'all' : view.filter,
      currentFolderId: view.folderId,
      searchQuery: view.query,
      sortKey: view.sortKey,
      sortDir: view.sortDir,
      viewMode: view.viewMode,
    });
  };

  const handleDelete = async (id: string) => {
    await deleteView(id);
    setMissingView(null);
    load();
  };

  return (
    <div className="saved-views-section">
      <div className="saved-views-header">
        <span>Saved Views</span>
        <button
          className="icon-btn"
          data-testid="saved-view-save"
          onClick={() => setShowSave(!showSave)}
          title="Save current view"
          aria-label="Save current view"
        >
          <IconPlus size={14} />
        </button>
      </div>
      {showSave && (
        <div className="saved-view-save">
          <input
            className="form-input form-input-sm"
            placeholder="View name…"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
          />
          <button className="btn btn-sm btn-primary" onClick={handleSave}>Save</button>
        </div>
      )}
      {missingView && (
        <div className="saved-view-missing" data-testid="saved-view-missing">
          <div className="saved-view-missing-header">
            <IconAlertTriangle size={14} />
            <span>Folder no longer exists</span>
          </div>
          <p className="saved-view-missing-name">{missingView.name}</p>
          <button
            className="btn btn-sm btn-danger"
            data-testid="saved-view-missing-delete"
            onClick={() => handleDelete(missingView.id)}
          >
            Delete view
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => setMissingView(null)}
          >
            Cancel
          </button>
        </div>
      )}
      <div className="saved-views-list">
        {views.map(view => (
          <div key={view.id} className="saved-view-item" data-testid="saved-view-item">
            <button className="saved-view-name" onClick={() => handleApply(view)}>
              {view.name}
            </button>
            <button
              className="icon-btn"
              onClick={() => handleDelete(view.id)}
              aria-label={`Delete saved view ${view.name}`}
            >
              <IconX size={12} />
            </button>
          </div>
        ))}
        {views.length === 0 && (
          <span className="text-tertiary text-sm">No saved views</span>
        )}
      </div>
    </div>
  );
}
