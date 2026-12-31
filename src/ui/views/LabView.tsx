import { useCallback, useEffect, useRef, useState } from 'react';
import { safeFolder } from '../../core/vault/manager';
import type { VaultItemSummary, VaultStatus } from '../../core/vault/types';
import { formatSize, formatDate } from '../../core/utils/format';
import { ConfirmDialog } from '../components/Modals';
import {
  IconAlertTriangle,
  IconDownload,
  IconFlask,
  IconKey,
  IconLock,
  IconShield,
  IconTrash,
  IconUnlock,
  IconUpload,
  IconFile,
} from '../components/Icons';

export function LabView() {
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [items, setItems] = useState<VaultItemSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Setup / unlock / recovery fields
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [recoveryKeyShown, setRecoveryKeyShown] = useState<string | null>(null);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [newPin, setNewPin] = useState('');

  // Backup / restore modal state
  const [backupPin, setBackupPin] = useState('');
  const [showBackupPanel, setShowBackupPanel] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<VaultItemSummary | null>(null);
  const [confirmDestroy, setConfirmDestroy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await safeFolder.getStatus();
      setStatus(next);
      if (next.unlocked) {
        const list = await safeFolder.listItems();
        setItems(list);
      } else {
        setItems([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsub = safeFolder.subscribe(() => { void refresh(); });
    return unsub;
  }, [refresh]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (pin !== confirmPin) {
      setError('PIN entries do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await safeFolder.setup(pin);
      setRecoveryKeyShown(res.recoveryKey);
      setPin('');
      setConfirmPin('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await safeFolder.unlock(pin);
      setPin('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await safeFolder.recover(recoveryInput, newPin);
      setRecoveryInput('');
      setNewPin('');
      setRecoveryMode(false);
      setNotice('Vault recovered and PIN updated.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        await safeFolder.addFile(file);
      }
      setNotice(`Encrypted and stored ${files.length} file(s).`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownload = async (item: VaultItemSummary) => {
    setError(null);
    try {
      const { meta, bytes } = await safeFolder.readItemBytes(item.id);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: meta.mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = meta.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = (item: VaultItemSummary) => {
    setDeleteTarget(item);
  };

  const confirmDeleteItem = async () => {
    if (!deleteTarget) return;
    const item = deleteTarget;
    setError(null);
    await safeFolder.deleteItem(item.id);
    setDeleteTarget(null);
    setNotice(`Deleted "${item.name}" from Safe Folder.`);
    await refresh();
  };

  const handleExportBackup = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const envelope = await safeFolder.exportBackup(backupPin);
      const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rfiles-safe-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupPin('');
      setNotice('Encrypted backup exported.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportBackup = async (file: File | undefined) => {
    if (!file) return;
    if (!backupPin) {
      setError('Enter the backup PIN before importing.');
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const text = await file.text();
      const count = await safeFolder.importBackup(text, backupPin);
      setBackupPin('');
      setShowBackupPanel(false);
      setNotice(`Restored ${count} encrypted item(s) from backup.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const handleDestroy = () => {
    setConfirmDestroy(true);
  };

  const confirmDestroyVault = async () => {
    setError(null);
    await safeFolder.destroyVault();
    setConfirmDestroy(false);
    setRecoveryKeyShown(null);
    setNotice('Safe Folder wiped.');
    await refresh();
  };

  if (!status) {
    return (
      <div className="hub-view">
        <div className="muted">Checking Safe Folder status…</div>
      </div>
    );
  }

  return (
    <div className="hub-view">
      <div className="hub-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h1>Lab — Safe Folder</h1>
          <span className="sidebar-badge">Experimental</span>
        </div>
        <p>Client-side AES-256-GCM encrypted vault stored in an isolated browser database.</p>
      </div>

      <div className="vault-banner">
        <IconAlertTriangle size={16} />
        <div>
          <strong>Honest threat model:</strong> Files, names, and metadata are encrypted in a separate{' '}
          <span className="mono">rfiles-vault</span> IndexedDB store using PBKDF2-SHA-256 (310,000 iterations) and
          AES-256-GCM. It protects against casual browsing and shared-device snooping, but cannot protect against a
          compromised OS, malicious browser extensions, or clearing browser storage. Always keep an encrypted backup
          and store your recovery key offline.
        </div>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}
      {notice && (
        <div className="alert alert-success" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}

      {!status.supported && (
        <div className="vault-card">
          <h3>Web Crypto Unavailable</h3>
          <p className="muted">Open R-FILES over HTTPS or localhost to use Safe Folder.</p>
        </div>
      )}

      {status.supported && recoveryKeyShown && (
        <div className="vault-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <IconKey size={18} />
            <h3 style={{ margin: 0 }}>Save Your Recovery Key</h3>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>
            This key is shown only once. If you forget your PIN, you need this key to unwrap your vault.
          </p>
          <div className="vault-recovery-box">{recoveryKeyShown}</div>
          <button
            className="btn btn-primary"
            style={{ width: '100%' }}
            onClick={() => setRecoveryKeyShown(null)}
          >
            I have saved my recovery key
          </button>
        </div>
      )}

      {status.supported && !status.initialized && !recoveryKeyShown && (
        <form className="vault-card" onSubmit={handleSetup}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <IconFlask size={20} />
            <h3 style={{ margin: 0 }}>Set Up Safe Folder</h3>
          </div>
          <div className="vault-field">
            <label htmlFor="vault-setup-pin">PIN / Passphrase (min 6 characters)</label>
            <input
              id="vault-setup-pin"
              type="password"
              className="vault-input"
              value={pin}
              onChange={e => setPin(e.target.value)}
              minLength={6}
              required
              autoComplete="new-password"
            />
          </div>
          <div className="vault-field">
            <label htmlFor="vault-setup-confirm">Confirm PIN / Passphrase</label>
            <input
              id="vault-setup-confirm"
              type="password"
              className="vault-input"
              value={confirmPin}
              onChange={e => setConfirmPin(e.target.value)}
              minLength={6}
              required
              autoComplete="new-password"
            />
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
            <IconShield size={16} /> {busy ? 'Deriving keys…' : 'Create Encrypted Vault'}
          </button>
        </form>
      )}

      {status.supported && status.initialized && !status.unlocked && !recoveryKeyShown && (
        <div className="vault-card">
          {!recoveryMode ? (
            <form onSubmit={handleUnlock}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <IconLock size={20} />
                <h3 style={{ margin: 0 }}>Safe Folder Locked</h3>
              </div>
              <p className="muted" style={{ marginTop: 0 }}>
                {status.itemCount} encrypted item(s) stored in isolated vault.
              </p>
              <div className="vault-field">
                <label htmlFor="vault-unlock-pin">Enter PIN / Passphrase</label>
                <input
                  id="vault-unlock-pin"
                  type="password"
                  className="vault-input"
                  value={pin}
                  onChange={e => setPin(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
                <IconUnlock size={16} /> {busy ? 'Unlocking…' : 'Unlock Vault'}
              </button>
              <div style={{ marginTop: 12, textAlign: 'center' }}>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => { setRecoveryMode(true); setError(null); }}
                >
                  Forgot PIN? Use recovery key
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRecover}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <IconKey size={20} />
                <h3 style={{ margin: 0 }}>Recover Safe Folder</h3>
              </div>
              <div className="vault-field">
                <label htmlFor="vault-rec-key">Recovery Key</label>
                <input
                  id="vault-rec-key"
                  type="text"
                  className="vault-input mono"
                  placeholder="XXXX-XXXX-XXXX-XXXX-..."
                  value={recoveryInput}
                  onChange={e => setRecoveryInput(e.target.value)}
                  required
                />
              </div>
              <div className="vault-field">
                <label htmlFor="vault-rec-pin">New PIN / Passphrase (min 6 characters)</label>
                <input
                  id="vault-rec-pin"
                  type="password"
                  className="vault-input"
                  value={newPin}
                  onChange={e => setNewPin(e.target.value)}
                  minLength={6}
                  required
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setRecoveryMode(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
                  {busy ? 'Recovering…' : 'Reset PIN & Unlock'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {status.supported && status.unlocked && !recoveryKeyShown && (
        <div>
          <div className="vault-toolbar">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="btn btn-primary"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
              >
                <IconUpload size={15} /> Add encrypted file
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={e => void handleAddFiles(e.target.files)}
              />
              <button className="btn" onClick={() => setShowBackupPanel(v => !v)}>
                <IconShield size={15} /> Backup / Restore
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Auto-lock:
                <select
                  className="vault-input"
                  style={{ width: 'auto', display: 'inline-block', marginLeft: 6, padding: '4px 8px' }}
                  value={status.autoLockMinutes}
                  onChange={e => void safeFolder.setAutoLockMinutes(Number(e.target.value))}
                >
                  <option value={1}>1 min</option>
                  <option value={5}>5 min</option>
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={0}>Tab hide only</option>
                </select>
              </label>
              <button className="btn" onClick={() => safeFolder.lock()}>
                <IconLock size={15} /> Lock now
              </button>
            </div>
          </div>

          {showBackupPanel && (
            <div className="vault-card" style={{ maxWidth: '100%', margin: '0 0 18px' }}>
              <h4 style={{ marginTop: 0 }}>Encrypted Backup & Restore</h4>
              <p className="muted" style={{ fontSize: 12.5 }}>
                Requires your PIN to re-authenticate. Backup files stay fully encrypted with your AES-256-GCM DEK.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="password"
                  className="vault-input"
                  style={{ maxWidth: 240 }}
                  placeholder="Confirm PIN"
                  value={backupPin}
                  onChange={e => setBackupPin(e.target.value)}
                />
                <button className="btn" onClick={() => void handleExportBackup()} disabled={busy || !backupPin}>
                  <IconDownload size={15} /> Export backup
                </button>
                <button className="btn" onClick={() => restoreInputRef.current?.click()} disabled={busy || !backupPin}>
                  <IconUpload size={15} /> Restore backup
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={e => void handleImportBackup(e.target.files?.[0])}
                />
                <button className="btn" style={{ color: 'var(--danger)', marginLeft: 'auto' }} onClick={() => void handleDestroy()}>
                  <IconTrash size={15} /> Wipe vault
                </button>
              </div>
            </div>
          )}

          {items.length === 0 ? (
            <div className="vault-card" style={{ textAlign: 'center' }}>
              <IconShield size={32} />
              <h3>Vault is empty</h3>
              <p className="muted">Add files above to encrypt their content, names, and metadata locally.</p>
            </div>
          ) : (
            <div className="vault-list">
              {items.map(item => (
                <div key={item.id} className="vault-item">
                  <div className="vault-item-main">
                    <IconFile size={18} />
                    <div style={{ minWidth: 0 }}>
                      <div className="vault-item-name">{item.name}</div>
                      <div className="vault-item-meta">
                        {formatSize(item.size)} · {formatDate(item.updatedAt)} · Encrypted
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn" onClick={() => void handleDownload(item)}>
                      <IconDownload size={14} /> Save copy
                    </button>
                    <button className="icon-btn" onClick={() => void handleDelete(item)} title="Delete permanently">
                      <IconTrash size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {deleteTarget && (
        <ConfirmDialog
          title="Delete from Safe Folder?"
          message={`Permanently delete "${deleteTarget.name}" from Safe Folder? This cannot be undone.`}
          confirmLabel="Delete permanently"
          danger
          onConfirm={confirmDeleteItem}
          onClose={() => setDeleteTarget(null)}
        />
      )}
      {confirmDestroy && (
        <ConfirmDialog
          title="Wipe Safe Folder?"
          message="Permanently wipe the entire Safe Folder vault and all encrypted files? This cannot be undone."
          confirmLabel="Wipe vault"
          danger
          onConfirm={confirmDestroyVault}
          onClose={() => setConfirmDestroy(false)}
        />
      )}
    </div>
  );
}
