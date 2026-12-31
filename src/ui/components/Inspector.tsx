import { useCallback, useEffect, useRef, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import { useAppStore } from '../../core/store/state';
import type { Node } from '../../types';
import { formatSize, formatDateTime } from '../../core/utils/format';
import { categoryOf, detectMismatch, CATEGORY_LABELS } from '../../core/fs/classify';
import { opToggleFavorite, opComputeHash } from '../../core/fs/operations';
import { verifyHash, HASH_ALGORITHM_LABEL, HASH_DISCLAIMER } from '../../core/fs/integrity';
import { formatErrorMessage } from '../../core/fs/errors';
import { showStatusToast } from './UndoToast';
import { getFileIcon, IconX, IconStar, IconStarFilled, IconEdit, IconTrash, IconAlertTriangle } from './Icons';
import { ArchiveInspector } from './ArchiveInspector';
import { ArchiveInspectModal, type ArchiveInfo } from './ArchiveInspectModal';
import { TextEditorModal, EDITABLE_TEXT_EXTS } from './TextEditorModal';
import type { ArchiveEntry } from '../../core/archive/safety';

const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'bz2']);
const IMAGE_PREVIEW_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);
const TEXT_PREVIEW_EXTS = new Set(['txt', 'md', 'json', 'csv', 'log', 'xml', 'yml', 'yaml']);
const TEXT_SLICE_BYTES = 500;

export function Inspector({ onRename, onDelete, refresh, onExtract }: {
  onRename: (node: Node) => void;
  onDelete: (nodes: Node[]) => void;
  refresh: () => void;
  onExtract: (info: ArchiveInfo, node: Node, entries: ArchiveEntry[], destMode: string) => Promise<void>;
}) {
  const { inspectorId, inspectorOpen, setInspectorOpen, spatialOrigin } = useAppStore();
  const [node, setNode] = useState<Node | null>(null);
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState(false);
  const [path, setPath] = useState<string>('');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<string | null>(null);
  const [showArchiveInspect, setShowArchiveInspect] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [archiveInfo, setArchiveInfo] = useState<ArchiveInfo | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const [hashing, setHashing] = useState(false);
  const [hashError, setHashError] = useState<string | null>(null);
  const [favBusy, setFavBusy] = useState(false);
  const [verifyInput, setVerifyInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<'match' | 'mismatch' | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const reloadInspector = useCallback(() => {
    setReloadTick(t => t + 1);
  }, []);

  useEffect(() => {
    if (inspectorOpen) {
      if (typeof document !== 'undefined') {
        openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      requestAnimationFrame(() => closeBtnRef.current?.focus());
    } else if (openerRef.current && typeof openerRef.current.focus === 'function') {
      openerRef.current.focus();
      openerRef.current = null;
    }
  }, [inspectorOpen]);

  useEffect(() => {
    if (!inspectorId) {
      setNode(null);
      setLoading(false);
      setMissing(false);
      setPath('');
      setPreviewImageUrl(null);
      setPreviewText(null);
      setMismatch(null);
      setShowArchiveInspect(false);
      setShowEditor(false);
      setArchiveInfo(null);
      setHash(null);
      setHashError(null);
      setVerifyInput('');
      setVerifyResult(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setMissing(false);
    setPreviewImageUrl(null);
    setPreviewText(null);
    setMismatch(null);
    setHash(null);
    setHashError(null);
    setVerifyInput('');
    setVerifyResult(null);

    (async () => {
      try {
        const n = await adapter.getNode(inspectorId);
        if (!active) return;
        if (!n) {
          setNode(null);
          setMissing(true);
          return;
        }
        setNode(n);

        const crumbs = await adapter.getBreadcrumbs(n.id);
        if (!active) return;
        const parentCrumbs = crumbs.slice(0, -1);
        setPath(parentCrumbs.map(c => c.name).join(' / ') || 'Home');

        setMismatch(detectMismatch(n.name, n.mime));

        if (n.origin === 'imported' && n.contentId && n.kind === 'file') {
          const ext = n.ext.toLowerCase();
          if (IMAGE_PREVIEW_EXTS.has(ext)) {
            const blob = await adapter.getContent(n.contentId);
            if (!active || !blob) return;
            objectUrl = URL.createObjectURL(blob);
            setPreviewImageUrl(objectUrl);
          } else if (TEXT_PREVIEW_EXTS.has(ext)) {
            const blob = await adapter.getContent(n.contentId);
            if (!active || !blob) return;
            // Bounded slice read avoids loading huge files just for a 500-char preview
            const text = await blob.slice(0, TEXT_SLICE_BYTES).text();
            if (!active) return;
            setPreviewText(text);
          }
        }
      } catch (err) {
        if (active) {
          console.error('Inspector load failed:', err);
          setMissing(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [inspectorId, reloadTick]);

  useEffect(() => {
    if (!inspectorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showArchiveInspect && !showEditor) {
        e.stopPropagation();
        setInspectorOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectorOpen, setInspectorOpen, showArchiveInspect, showEditor]);

  if (!inspectorOpen) return null;

  // Compute transform-origin in the Inspector's local coordinate frame (docked right)
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const panelW = Math.min(340, vw);
  const panelLeft = Math.max(0, vw - panelW);
  const originStyle =
    spatialOrigin && spatialOrigin.kind === 'details'
      ? {
          transformOrigin: `${Math.round(spatialOrigin.x + spatialOrigin.width / 2 - panelLeft)}px ${Math.round(spatialOrigin.y + spatialOrigin.height / 2)}px`,
        }
      : undefined;

  if (loading && !node) {
    return (
      <>
        <div className="inspector-overlay" onClick={() => setInspectorOpen(false)} />
        <aside className="inspector open inspector-spatial" style={originStyle} role="dialog" aria-modal="true" aria-label="Loading file details">
          <div className="inspector-header">
            <h3>Details</h3>
            <button ref={closeBtnRef} type="button" className="icon-btn" onClick={() => setInspectorOpen(false)} aria-label="Close inspector">
              <IconX size={18} />
            </button>
          </div>
          <div className="inspector-body">
            <div className="skeleton-block" style={{ height: 140, borderRadius: 14, marginBottom: 14 }} />
            <div className="skeleton-block" style={{ height: 18, width: '65%', marginBottom: 8 }} />
            <div className="skeleton-block" style={{ height: 14, width: '40%', marginBottom: 18 }} />
            <div className="skeleton-block" style={{ height: 110, borderRadius: 12 }} />
          </div>
        </aside>
      </>
    );
  }

  if (missing || !node) {
    return (
      <>
        <div className="inspector-overlay" onClick={() => setInspectorOpen(false)} />
        <aside className="inspector open inspector-spatial" style={originStyle} role="dialog" aria-modal="true" aria-label="Item unavailable">
          <div className="inspector-header">
            <h3>Details</h3>
            <button ref={closeBtnRef} type="button" className="icon-btn" onClick={() => setInspectorOpen(false)} aria-label="Close inspector">
              <IconX size={18} />
            </button>
          </div>
          <div className="inspector-body" style={{ textAlign: 'center', padding: '32px 18px' }}>
            <IconAlertTriangle size={32} className="text-danger" />
            <p className="text-secondary" style={{ marginTop: 10 }}>
              This item is no longer available. It may have been moved or deleted.
            </p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInspectorOpen(false)} style={{ marginTop: 12 }}>
              Close
            </button>
          </div>
        </aside>
      </>
    );
  }

  const isArchive = node.kind === 'file' && ARCHIVE_EXTS.has(node.ext);
  const isEditableText = node.kind === 'file' && node.origin === 'imported' && EDITABLE_TEXT_EXTS.has(node.ext.toLowerCase());

  const toggleFav = async () => {
    if (favBusy) return;
    setFavBusy(true);
    try {
      const updated = await opToggleFavorite(node.id);
      setNode(updated);
      refresh();
      showStatusToast(updated.favorite ? 'Added to Favorites' : 'Removed from Favorites', 'success');
    } catch (err) {
      showStatusToast(formatErrorMessage(err), 'error');
    } finally {
      setFavBusy(false);
    }
  };

  const computeHash = async () => {
    if (!node.contentId || hashing) return;
    setHashing(true);
    setHashError(null);
    try {
      const h = await opComputeHash(node);
      setHash(h);
    } catch (e) {
      setHashError(formatErrorMessage(e));
    } finally {
      setHashing(false);
    }
  };

  const handleVerify = () => {
    if (!hash && !node.hash) return;
    if (!verifyInput.trim()) return;
    const expected = hash || node.hash || '';
    setVerifyResult(verifyHash(expected, verifyInput) ? 'match' : 'mismatch');
  };

  const category = categoryOf(node);

  return (
    <>
      <div className="inspector-overlay" onClick={() => setInspectorOpen(false)} />
      <aside
        className="inspector open inspector-spatial"
        style={originStyle}
        role="dialog"
        aria-modal="true"
        aria-label={`Details for ${node.name}`}
      >
        <div className="inspector-header">
          <h3>Details</h3>
          <button ref={closeBtnRef} type="button" className="icon-btn" onClick={() => setInspectorOpen(false)} aria-label="Close inspector">
            <IconX size={18} />
          </button>
        </div>
        <div className="inspector-body">
          {isArchive ? (
            <ArchiveInspector
              node={node}
              onInspect={(info) => {
                setArchiveInfo(info);
                setShowArchiveInspect(true);
              }}
              onClose={() => {}}
            />
          ) : (
            <>
              <div className="inspector-preview">
                {previewImageUrl && node.origin === 'imported' ? (
                  <img src={previewImageUrl} alt={node.name} className="preview-image" />
                ) : previewText !== null && node.origin === 'imported' ? (
                  <pre className="preview-text">{previewText || '(Empty file)'}</pre>
                ) : node.origin === 'demo' && !node.contentId ? (
                  <>
                    {getFileIcon(node.ext, node.kind, 64)}
                    <span className="demo-note">Demo file, no content</span>
                  </>
                ) : (
                  getFileIcon(node.ext, node.kind, 64)
                )}
              </div>
              <div className="inspector-name">{node.name}</div>
              <div className="inspector-badges">
                {node.origin === 'imported' && <span className="badge-imported">Imported</span>}
                {node.favorite && <span className="badge-favorite">Favorite</span>}
                <span className="badge-category">{CATEGORY_LABELS[category] ?? category}</span>
              </div>

              {mismatch && (
                <div className="mismatch-warning">
                  <IconAlertTriangle size={14} />
                  <span>{mismatch}</span>
                </div>
              )}

              <div className="inspector-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => void toggleFav()}
                  disabled={favBusy}
                  title={node.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
                  aria-label={node.favorite ? 'Unfavorite' : 'Favorite'}
                >
                  {node.favorite ? <IconStarFilled size={18} /> : <IconStar size={18} />}
                </button>
                <button type="button" className="icon-btn" onClick={() => onRename(node)} title="Rename" aria-label="Rename">
                  <IconEdit size={18} />
                </button>
                {isEditableText && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => setShowEditor(true)} title="Edit text" aria-label="Edit text">
                    Edit
                  </button>
                )}
                <button type="button" className="icon-btn danger" onClick={() => onDelete([node])} title="Move to trash" aria-label="Move to trash">
                  <IconTrash size={18} />
                </button>
              </div>

              <div className="inspector-section">
                <h4>Information</h4>
                <dl className="meta-list">
                  <div><dt>Type</dt><dd>{node.kind === 'folder' ? 'Folder' : CATEGORY_LABELS[category] ?? category}</dd></div>
                  <div><dt>Size</dt><dd>{node.kind === 'folder' ? '—' : formatSize(node.size)}</dd></div>
                  {node.ext && <div><dt>Extension</dt><dd>.{node.ext}</dd></div>}
                  <div><dt>Path</dt><dd className="meta-path">{path}{path !== 'Home' ? ' / ' : ''}{node.name}</dd></div>
                  <div><dt>Created</dt><dd>{formatDateTime(node.createdAt)}</dd></div>
                  <div><dt>Modified</dt><dd>{formatDateTime(node.modifiedAt)}</dd></div>
                  <div><dt>Origin</dt><dd>{node.origin === 'demo' ? 'Demo' : 'Imported'}</dd></div>
                  {node.hash && <div><dt>Hash</dt><dd className="meta-hash">{node.hash.slice(0, 16)}…</dd></div>}
                </dl>
              </div>

              {node.kind === 'file' && (
                <div className="inspector-section">
                  <h4>{HASH_ALGORITHM_LABEL}</h4>
                  {node.origin === 'demo' && !node.contentId ? (
                    <p className="text-tertiary text-sm">Demo file, no content to hash</p>
                  ) : (
                    <>
                      {!hash && !node.hash && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          data-testid="inspector-hash-compute"
                          onClick={() => void computeHash()}
                          disabled={hashing}
                        >
                          {hashing ? 'Computing…' : 'Compute Hash'}
                        </button>
                      )}
                      {hashError && (
                        <p className="text-danger text-sm" role="alert" style={{ marginTop: 6 }}>
                          {hashError}
                        </p>
                      )}
                      {(hash || node.hash) && (
                        <>
                          <code className="hash-display">{hash || node.hash}</code>
                          <p className="text-tertiary text-sm">{HASH_DISCLAIMER}</p>
                          <div className="hash-verify">
                            <input
                              className="form-input form-input-sm"
                              aria-label="Expected SHA-256 hash"
                              placeholder="Paste expected hash…"
                              value={verifyInput}
                              onChange={e => { setVerifyInput(e.target.value); setVerifyResult(null); }}
                            />
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              data-testid="inspector-hash-verify"
                              onClick={handleVerify}
                              disabled={!verifyInput.trim()}
                            >
                              Verify
                            </button>
                          </div>
                          {verifyResult === 'match' && (
                            <span className="verify-match" role="status">✓ Match</span>
                          )}
                          {verifyResult === 'mismatch' && (
                            <span className="verify-mismatch" role="alert">✗ Mismatch</span>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {showArchiveInspect && archiveInfo && node && (
        <ArchiveInspectModal
          info={archiveInfo}
          node={node}
          onExtract={async (entries, destMode) => {
            await onExtract(archiveInfo, node, entries, destMode);
            setShowArchiveInspect(false);
            setShowEditor(false);
          }}
          onClose={() => setShowArchiveInspect(false)}
        />
      )}
      {showEditor && node && (
        <TextEditorModal
          node={node}
          onSaved={() => {
            reloadInspector();
            refresh();
            window.dispatchEvent(new CustomEvent('rfiles:refresh'));
          }}
          onClose={() => setShowEditor(false)}
        />
      )}
    </>
  );
}
