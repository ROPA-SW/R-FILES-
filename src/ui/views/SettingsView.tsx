import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { useAppStore } from '../../core/store/state';
import { adapter } from '../../core/fs/adapter';
import { formatSize } from '../../core/utils/format';
import { ConfirmDialog } from '../components/Modals';
import { IntegrityDiagnosticsCard } from '../components/IntegrityDiagnosticsCard';
import { buildFolderManifest, downloadManifest } from '../../core/fs/manifest';
import type { InteractionMode, PerformanceMode, ThemeMode } from '../../types';
import { IconSun, IconMoon, IconTrash, IconHardDrive, IconInfo, IconShield } from '../components/Icons';

export interface SettingsViewHandle {
  isDirty: () => boolean;
  save: () => Promise<boolean>;
  discard: () => void;
}

interface SettingsViewProps {
  onBack: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export const SettingsView = forwardRef<SettingsViewHandle, SettingsViewProps>(function SettingsView(
  { onBack, onDirtyChange },
  ref,
) {
  const {
    theme, setTheme,
    interactionMode, setInteractionMode,
    performanceMode, setPerformanceMode,
    showHidden, setShowHidden,
    showExtensions, setShowExtensions,
  } = useAppStore();

  // Draft state enables real Save / Discard / Cancel unsaved-changes protection
  const [draftTheme, setDraftTheme] = useState<ThemeMode>(theme);
  const [draftMode, setDraftMode] = useState<InteractionMode>(interactionMode);
  const [draftPerf, setDraftPerf] = useState<PerformanceMode>(performanceMode);
  const [draftHidden, setDraftHidden] = useState<boolean>(showHidden);
  const [draftExtensions, setDraftExtensions] = useState<boolean>(showExtensions);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const [confirmReset, setConfirmReset] = useState(false);
  const [stats, setStats] = useState<{ total: number | null; used: number } | null>(null);
  const [storageEstimate, setStorageEstimate] = useState<{ usage: number; quota: number | null } | null>(null);

  const dirty =
    draftTheme !== theme ||
    draftMode !== interactionMode ||
    draftPerf !== performanceMode ||
    draftHidden !== showHidden ||
    draftExtensions !== showExtensions;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    adapter.getStorageStats()
      .then(s => {
        setStats({ total: s.total, used: s.used });
        if (s.browserEstimate) {
          setStorageEstimate(s.browserEstimate);
        }
      })
      .catch(() => {});
  }, []);

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      setTheme(draftTheme);
      setInteractionMode(draftMode);
      setPerformanceMode(draftPerf);
      setShowHidden(draftHidden);
      setShowExtensions(draftExtensions);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
      return true;
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save settings.');
      return false;
    } finally {
      setSaving(false);
    }
  }, [saving, draftTheme, draftMode, draftPerf, draftHidden, draftExtensions, setTheme, setInteractionMode, setPerformanceMode, setShowHidden, setShowExtensions]);

  const handleDiscard = useCallback(() => {
    setDraftTheme(theme);
    setDraftMode(interactionMode);
    setDraftPerf(performanceMode);
    setDraftHidden(showHidden);
    setDraftExtensions(showExtensions);
    setSaveError(null);
  }, [theme, interactionMode, performanceMode, showHidden, showExtensions]);

  useImperativeHandle(ref, () => ({
    isDirty: () => dirty,
    save: handleSave,
    discard: handleDiscard,
  }), [dirty, handleSave, handleDiscard]);

  const handleReset = async () => {
    await adapter.resetDemo();
    setConfirmReset(false);
    window.location.reload();
  };

  const usagePercent =
    storageEstimate && storageEstimate.quota && storageEstimate.quota > 0
      ? Math.min(100, (storageEstimate.usage / storageEstimate.quota) * 100)
      : 0;

  return (
    <div className="settings-view">
      <header className="topbar">
        <button className="btn btn-secondary btn-sm" onClick={onBack}>← Back</button>
        <h2>Settings</h2>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {savedNotice && !dirty && <span className="text-sm" style={{ color: 'var(--success)' }}>Saved</span>}
          {dirty && (
            <>
              <button className="btn btn-secondary btn-sm" onClick={handleDiscard} disabled={saving}>
                Discard
              </button>
              <button className="btn btn-primary btn-sm" onClick={() => void handleSave()} disabled={saving}>
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </>
          )}
        </div>
      </header>

      <div className="settings-body">
        {saveError && (
          <div className="settings-error" role="alert">{saveError}</div>
        )}

        <section className="settings-section">
          <h3>Appearance</h3>
          <div className="setting-row">
            <span>Theme</span>
            <div className="theme-toggle">
              <button
                className={`theme-btn ${draftTheme === 'dark' ? 'active' : ''}`}
                onClick={() => setDraftTheme('dark')}
              >
                <IconMoon size={15} /> Dark
              </button>
              <button
                className={`theme-btn ${draftTheme === 'light' ? 'active' : ''}`}
                onClick={() => setDraftTheme('light')}
              >
                <IconSun size={15} /> Light
              </button>
              <button
                className={`theme-btn ${draftTheme === 'midnight' ? 'active' : ''}`}
                onClick={() => setDraftTheme('midnight')}
              >
                <IconShield size={15} /> Midnight
              </button>
            </div>
          </div>
          {draftTheme !== theme && (
            <p className="text-tertiary text-sm" style={{ marginTop: 6 }}>
              Theme change pending — tap <strong>Save Changes</strong> to apply.
            </p>
          )}
        </section>

        <section className="settings-section">
          <h3>Interaction Mode</h3>
          <div className="setting-row">
            <span>Input behavior</span>
            <div className="theme-toggle">
              {(['auto', 'touch', 'desktop'] as const).map(m => (
                <button
                  key={m}
                  className={`theme-btn ${draftMode === m ? 'active' : ''}`}
                  onClick={() => setDraftMode(m)}
                >
                  {m === 'auto' ? 'Auto' : m === 'touch' ? 'Touch' : 'Desktop'}
                </button>
              ))}
            </div>
          </div>
          <p className="text-tertiary text-sm" style={{ marginTop: 6 }}>
            Touch mode opens items on single tap and selects on long-press.
            Desktop mode shows checkboxes, single-click select, double-click open, and Shift-range selection.
          </p>
        </section>

        <section className="settings-section">
          <h3>File Display</h3>
          <div className="setting-row">
            <span>Show hidden files</span>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draftHidden}
                onChange={e => setDraftHidden(e.target.checked)}
              />
              <span className="toggle-slider" />
            </label>
          </div>
          <div className="setting-row">
            <span>Show file extensions</span>
            <label className="toggle">
              <input
                type="checkbox"
                checked={draftExtensions}
                onChange={e => setDraftExtensions(e.target.checked)}
              />
              <span className="toggle-slider" />
            </label>
          </div>
        </section>

        {stats && (
          <section className="settings-section">
            <h3><IconHardDrive size={18} /> Storage</h3>
            {storageEstimate && storageEstimate.quota !== null && (
              <div className="storage-bar">
                <div className="storage-fill" style={{ width: `${usagePercent}%` }} />
              </div>
            )}
            <p className="text-secondary text-sm">
              App-managed files: {formatSize(stats.used)}
            </p>
            {storageEstimate ? (
              <p className="text-tertiary text-sm" style={{ marginTop: 4 }}>
                {storageEstimate.quota !== null
                  ? `Browser estimate: ${formatSize(storageEstimate.usage)} used of ${formatSize(storageEstimate.quota)} estimated quota (${usagePercent.toFixed(1)}%)`
                  : `Browser estimate: ${formatSize(storageEstimate.usage)} used (quota unavailable)`}
              </p>
            ) : (
              <p className="text-tertiary text-sm" style={{ marginTop: 4 }}>
                Browser storage estimate is not available in this browser.
              </p>
            )}
          </section>
        )}

        <section className="settings-section">
          <h3><IconInfo size={18} /> About R-Files</h3>
          <p className="text-secondary" style={{ marginBottom: 8 }}>
            <strong>R-Files {APP_VERSION}</strong> — a local-first web file manager by ROPA-SW.
          </p>
          <p className="text-secondary text-sm">
            All your files stay in your browser IndexedDB storage. Nothing is uploaded to any server.
          </p>
        </section>

        <section className="settings-section">
          <h3>Performance Mode</h3>
          <div className="setting-row">
            <span>Device profile</span>
            <div className="theme-toggle">
              {(['standard', 'lite'] as const).map(p => (
                <button
                  key={p}
                  className={`theme-btn ${draftPerf === p ? 'active' : ''}`}
                  onClick={() => setDraftPerf(p)}
                >
                  {p === 'standard' ? 'Standard' : 'Lite'}
                </button>
              ))}
            </div>
          </div>
          <p className="text-tertiary text-sm" style={{ marginTop: 6 }}>
            Lite mode caps preview cache size, pauses video frame decoding, and disables FLIP animations for low-memory Android devices.
          </p>
        </section>

        <IntegrityDiagnosticsCard />

        <section className="settings-section">
          <h3>Backup Verification</h3>
          <div className="setting-row">
            <div>
              <span>Export folder manifest</span>
              <p className="text-secondary text-sm">Downloads a read-only JSON list of paths, sizes, timestamps, and cached hashes (no file contents).</p>
            </div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const all = await adapter.listAll(false);
                downloadManifest(buildFolderManifest(all, null, 'Internal Storage'));
              }}
            >
              Export JSON
            </button>
          </div>
        </section>

        <section className="settings-section danger-zone">
          <h3><IconTrash size={18} /> Danger Zone</h3>
          <div className="setting-row">
            <div>
              <span>Reset Demo Data</span>
              <p className="text-secondary text-sm">Restores the original demo files and folders. Your imported files and user-created folders are kept.</p>
            </div>
            <button className="btn btn-danger btn-sm" onClick={() => setConfirmReset(true)}>Reset</button>
          </div>
        </section>
      </div>

      {confirmReset && (
        <ConfirmDialog
          title="Reset Demo Data"
          message="This will reset the demo files and folders back to their initial state. Your imported files and user-created folders will be kept. Continue?"
          confirmLabel="Reset Demo Data"
          danger
          onConfirm={handleReset}
          onClose={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
});
