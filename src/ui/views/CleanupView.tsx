import { useEffect, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import { analyzeCleanup, type CleanupReport } from '../../core/fs/cleanup';
import { formatSize } from '../../core/utils/format';
import type { Node } from '../../types';
import { useAppStore } from '../../core/store/state';
import { getFileIcon } from '../components/Icons';

export function CleanupView() {
  const [report, setReport] = useState<CleanupReport | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { setSelectedIds, setActiveFilter } = useAppStore();

  useEffect(() => {
    adapter.listAll(true).then(nodes => {
      setReport(analyzeCleanup(nodes));
    });
  }, []);

  const handleReview = (nodes: Node[]) => {
    setSelectedIds(new Set(nodes.map(n => n.id)));
    setActiveFilter('all');
  };

  if (!report) return <div className="browser-loading">Analyzing…</div>;

  const sections = [
    { key: 'temp', title: 'Temporary Files', nodes: report.tempFiles, bytes: report.tempFiles.reduce((s, n) => s + n.size, 0) },
    { key: 'trash', title: 'Trash', bytes: report.trashBytes, count: null },
    { key: 'duplicates', title: 'Duplicate Waste', bytes: report.duplicateWastedBytes, count: null },
    { key: 'empty', title: 'Empty Folders', nodes: report.emptyFolders, bytes: 0 },
    { key: 'old', title: 'Files Older Than 1 Year', nodes: report.oldFiles, bytes: report.oldFiles.reduce((s, n) => s + n.size, 0) },
    { key: 'large', title: 'Large Files (>100 MB)', nodes: report.largeFiles, bytes: report.largeFiles.reduce((s, n) => s + n.size, 0) },
  ];

  return (
    <div className="cleanup-view">
      <div className="cleanup-header">
        <h2>Cleanup Analysis</h2>
        <div className="reclaimable-card">
          <span className="reclaimable-label">Total reclaimable</span>
          <span className="reclaimable-value">{formatSize(report.totalReclaimable)}</span>
          <span className="reclaimable-note">temp + trash + duplicates (old/large excluded)</span>
        </div>
      </div>

      <div className="cleanup-sections">
        {sections.map(section => {
          const count = section.count ?? section.nodes?.length ?? 0;
          const isExpanded = expanded === section.key;
          return (
            <div key={section.key} className="cleanup-section">
              <div className="cleanup-section-header">
                <button
                  className="cleanup-section-toggle"
                  onClick={() => setExpanded(isExpanded ? null : section.key)}
                >
                  <span>{isExpanded ? '▼' : '▶'}</span>
                  <span className="cleanup-section-title">{section.title}</span>
                  <span className="cleanup-section-count">{count} items</span>
                  <span className="cleanup-section-bytes">{formatSize(section.bytes)}</span>
                </button>
                {section.nodes && section.nodes.length > 0 && (
                  <button
                    className="btn btn-sm btn-secondary"
                    data-testid="cleanup-review"
                    onClick={() => handleReview(section.nodes!)}
                  >
                    Review
                  </button>
                )}
              </div>
              {isExpanded && section.nodes && (
                <div className="cleanup-section-list">
                  {section.nodes.slice(0, 20).map(n => (
                    <div key={n.id} className="cleanup-item">
                      <span className="cleanup-item-icon">{getFileIcon(n.ext, n.kind, 16)}</span>
                      <span className="cleanup-item-name">{n.name}</span>
                      <span className="cleanup-item-size">{n.kind === 'file' ? formatSize(n.size) : '—'}</span>
                    </div>
                  ))}
                  {section.nodes.length > 20 && (
                    <span className="text-tertiary text-sm">…and {section.nodes.length - 20} more</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="cleanup-note text-tertiary text-sm">
        Recommendations only. No files are deleted from this view. Use Review to select items, then delete through the normal file browser with undo.
      </p>
    </div>
  );
}
