import { useEffect, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import { analyzeStorage, type StorageAnalysis } from '../../core/fs/storage';
import { CATEGORY_LABELS } from '../../core/fs/classify';
import { formatSize, formatDate } from '../../core/utils/format';
import { getFileIcon } from '../components/Icons';

export function StorageView() {
  const [analysis, setAnalysis] = useState<StorageAnalysis | null>(null);

  useEffect(() => {
    adapter.listAll(false).then(nodes => setAnalysis(analyzeStorage(nodes)));
  }, []);

  if (!analysis) return <div className="browser-loading">Analyzing storage…</div>;

  const maxCatBytes = Math.max(...analysis.byCategory.map(c => c.bytes), 1);
  const maxFolderBytes = Math.max(...analysis.byTopFolder.map(f => f.bytes), 1);

  return (
    <div className="storage-view">
      <div className="storage-stats-row">
        <div className="stat-card">
          <span className="stat-value">{formatSize(analysis.totalBytes)}</span>
          <span className="stat-label">Total used</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{analysis.fileCount}</span>
          <span className="stat-label">Files</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{analysis.folderCount}</span>
          <span className="stat-label">Folders</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{formatSize(analysis.trashBytes)}</span>
          <span className="stat-label">In trash</span>
        </div>
      </div>

      <section className="storage-section">
        <h3>By Category</h3>
        {analysis.byCategory.map(cat => (
          <div key={cat.category} className="storage-bar-row">
            <span className="storage-bar-label">{CATEGORY_LABELS[cat.category] ?? cat.category}</span>
            <div className="storage-bar-track">
              <div
                className="storage-bar-fill"
                style={{ width: `${(cat.bytes / maxCatBytes) * 100}%` }}
              />
            </div>
            <span className="storage-bar-value">{formatSize(cat.bytes)} · {cat.count}</span>
          </div>
        ))}
      </section>

      <section className="storage-section">
        <h3>By Top-Level Folder</h3>
        {analysis.byTopFolder.map(folder => (
          <div key={folder.folder} className="storage-bar-row">
            <span className="storage-bar-label">{folder.folder}</span>
            <div className="storage-bar-track">
              <div
                className="storage-bar-fill alt"
                style={{ width: `${(folder.bytes / maxFolderBytes) * 100}%` }}
              />
            </div>
            <span className="storage-bar-value">{formatSize(folder.bytes)} · {folder.count}</span>
          </div>
        ))}
      </section>

      <section className="storage-section">
        <h3>Largest Files</h3>
        <div className="largest-list">
          {analysis.largest.map(f => (
            <div key={f.id} className="largest-item">
              <span className="largest-icon">{getFileIcon(f.ext, f.kind, 20)}</span>
              <span className="largest-name">{f.name}</span>
              <span className="largest-size">{formatSize(f.size)}</span>
              <span className="largest-date">{formatDate(f.modifiedAt)}</span>
            </div>
          ))}
        </div>
      </section>

      {analysis.emptyFolders.length > 0 && (
        <section className="storage-section">
          <h3>Empty Folders ({analysis.emptyFolders.length})</h3>
          <div className="empty-folders-list">
            {analysis.emptyFolders.map(f => (
              <span key={f.id} className="empty-folder-chip">{f.name}</span>
            ))}
          </div>
        </section>
      )}

      {analysis.olderThanYear.length > 0 && (
        <section className="storage-section">
          <h3>Older Than 1 Year ({analysis.olderThanYear.length})</h3>
          <div className="largest-list">
            {analysis.olderThanYear.slice(0, 5).map(f => (
              <div key={f.id} className="largest-item">
                <span className="largest-icon">{getFileIcon(f.ext, f.kind, 20)}</span>
                <span className="largest-name">{f.name}</span>
                <span className="largest-size">{formatSize(f.size)}</span>
                <span className="largest-date">{formatDate(f.modifiedAt)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
