import { useEffect, useRef, useState } from 'react';
import type { Node } from '../../types';
import { adapter } from '../../core/fs/adapter';
import { formatSize, formatDate } from '../../core/utils/format';
import { getFileIcon, IconX, IconFolder, IconInfo } from './Icons';

interface QuickPeekProps {
  node: Node;
  onClose: () => void;
  onOpen: (node: Node) => void;
  onInspect: (node: Node) => void;
}

const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'ts', 'tsx', 'js', 'jsx', 'css', 'html', 'xml', 'yml', 'yaml', 'log']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);
const MAX_TEXT_PREVIEW_BYTES = 4000;

export function QuickPeek({ node, onClose, onOpen, onInspect }: QuickPeekProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    closeBtnRef.current?.focus();
    return () => {
      if (openerRef.current && typeof openerRef.current.focus === 'function') {
        openerRef.current.focus();
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setImageUrl(null);
    setTextPreview(null);
    setPreviewError(null);

    if (node.kind !== 'file' || !node.contentId) {
      return;
    }

    const ext = node.ext.toLowerCase();
    if (!IMAGE_EXTS.has(ext) && !TEXT_EXTS.has(ext)) {
      return;
    }

    setLoading(true);
    adapter.getContent(node.contentId)
      .then(async (blob) => {
        if (!active) return;
        if (!blob) {
          setPreviewError('Preview content is unavailable.');
          return;
        }
        if (IMAGE_EXTS.has(ext)) {
          createdUrl = URL.createObjectURL(blob);
          setImageUrl(createdUrl);
        } else if (TEXT_EXTS.has(ext)) {
          // Bounded slice read avoids loading huge text files entirely into memory
          const text = await blob.slice(0, MAX_TEXT_PREVIEW_BYTES).text();
          if (active) setTextPreview(text);
        }
      })
      .catch(() => {
        if (active) setPreviewError('Could not load preview for this file.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [node.id, node.contentId, node.ext, node.kind]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="quick-peek-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Quick Peek: ${node.name}`}>
      <div className="quick-peek-card" onClick={e => e.stopPropagation()}>
        <div className="quick-peek-header">
          <div className="quick-peek-title">
            {getFileIcon(node.ext, node.kind, 20)}
            <span>{node.name}</span>
          </div>
          <button ref={closeBtnRef} type="button" className="icon-btn" onClick={onClose} aria-label="Close Quick Peek">
            <IconX size={18} />
          </button>
        </div>

        <div className="quick-peek-body">
          {loading && <div className="muted" style={{ textAlign: 'center', padding: '18px 0' }}>Loading preview…</div>}
          {!loading && imageUrl && (
            <img src={imageUrl} alt={node.name} className="quick-peek-preview-img" />
          )}
          {!loading && textPreview !== null && (
            <pre className="quick-peek-preview-text">{textPreview || '(Empty file)'}</pre>
          )}
          {!loading && !imageUrl && textPreview === null && (
            <div style={{ textAlign: 'center', padding: '20px 12px', color: 'var(--text-secondary)' }}>
              <div style={{ marginBottom: 10 }}>{getFileIcon(node.ext, node.kind, 42)}</div>
              <div>
                {previewError
                  ? previewError
                  : node.kind === 'folder'
                    ? 'Folder preview'
                    : node.contentId
                      ? 'No inline preview for this type'
                      : 'Demo item (metadata only)'}
              </div>
            </div>
          )}

          <div className="quick-peek-meta">
            <div>
              <div className="quick-peek-meta-label">Kind</div>
              <div>{node.kind === 'folder' ? 'Folder' : node.ext ? node.ext.toUpperCase() : 'File'}</div>
            </div>
            <div>
              <div className="quick-peek-meta-label">Size</div>
              <div>{node.kind === 'folder' ? '—' : formatSize(node.size)}</div>
            </div>
            <div>
              <div className="quick-peek-meta-label">Modified</div>
              <div>{formatDate(node.modifiedAt)}</div>
            </div>
            <div>
              <div className="quick-peek-meta-label">Origin</div>
              <div>{node.origin === 'demo' ? 'Demo' : 'Imported'}</div>
            </div>
          </div>
        </div>

        <div className="quick-peek-footer">
          <button type="button" className="btn" onClick={() => { onClose(); onInspect(node); }}>
            <IconInfo size={15} /> Details
          </button>
          <button type="button" className="btn btn-primary" onClick={() => { onClose(); onOpen(node); }}>
            {node.kind === 'folder' && <IconFolder size={15} />}
            Open
          </button>
        </div>
      </div>
    </div>
  );
}
