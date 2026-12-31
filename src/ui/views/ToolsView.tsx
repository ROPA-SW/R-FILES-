import { useAppStore } from '../../core/store/state';
import {
  IconCopyCheck,
  IconHardDrive,
  IconArchive,
  IconTrash,
  IconEdit,
  IconSearch,
  IconFileText,
  IconMove,
} from '../components/Icons';

export function ToolsView() {
  const { setActiveFilter, openBatchRename, selectedIds } = useAppStore();

  const handleBatchRename = () => {
    if (selectedIds.size > 0) {
      openBatchRename(Array.from(selectedIds));
    } else {
      setActiveFilter('files', { direction: 'left' });
    }
  };

  return (
    <div className="hub-view">
      <div className="hub-header">
        <h1>Tools</h1>
        <p>Analyse storage, find duplicates, organise files, and manage archives safely.</p>
      </div>

      <div className="hub-section">
        <div className="hub-section-title">Analyse</div>
        <div className="hub-grid">
          <button className="hub-card" onClick={() => setActiveFilter('duplicates', { direction: 'left' })}>
            <div className="hub-card-icon"><IconCopyCheck size={18} /></div>
            <div className="hub-card-title">Duplicates</div>
            <div className="hub-card-desc">Scan for identical files by size and SHA-256 fingerprint.</div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('storage', { direction: 'left' })}>
            <div className="hub-card-icon"><IconHardDrive size={18} /></div>
            <div className="hub-card-title">Storage</div>
            <div className="hub-card-desc">Inspect browser storage usage and quota estimates.</div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('large', { direction: 'left' })}>
            <div className="hub-card-icon"><IconFileText size={18} /></div>
            <div className="hub-card-title">Large Files</div>
            <div className="hub-card-desc">Quickly spot the largest items consuming space.</div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('files', { direction: 'left' })}>
            <div className="hub-card-icon"><IconMove size={18} /></div>
            <div className="hub-card-title">Compare Files</div>
            <div className="hub-card-desc">Right-click or long-press any file to compare side by side.</div>
          </button>
        </div>
      </div>

      <div className="hub-section">
        <div className="hub-section-title">Organise</div>
        <div className="hub-grid">
          <button className="hub-card" onClick={handleBatchRename}>
            <div className="hub-card-icon"><IconEdit size={18} /></div>
            <div className="hub-card-title">Batch Rename</div>
            <div className="hub-card-desc">
              {selectedIds.size > 0
                ? `Rename ${selectedIds.size} selected item(s) with live preview.`
                : 'Select items in Files to run atomic two-phase batch rename.'}
            </div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('cleanup', { direction: 'left' })}>
            <div className="hub-card-icon"><IconTrash size={18} /></div>
            <div className="hub-card-title">Cleanup</div>
            <div className="hub-card-desc">Review temporary items, old trash, and clutter candidates.</div>
          </button>
          <button className="hub-card" onClick={() => setActiveFilter('saved-searches', { direction: 'left' })}>
            <div className="hub-card-icon"><IconSearch size={18} /></div>
            <div className="hub-card-title">Search Tools</div>
            <div className="hub-card-desc">Manage saved searches and filter shortcuts.</div>
          </button>
        </div>
      </div>

      <div className="hub-section">
        <div className="hub-section-title">Archives</div>
        <div className="hub-grid">
          <button className="hub-card" onClick={() => setActiveFilter('archives', { direction: 'left' })}>
            <div className="hub-card-icon"><IconArchive size={18} /></div>
            <div className="hub-card-title">Archives</div>
            <div className="hub-card-desc">Inspect and extract ZIP, TAR, TAR.GZ, TGZ, and GZIP safely.</div>
          </button>
        </div>
      </div>
    </div>
  );
}
