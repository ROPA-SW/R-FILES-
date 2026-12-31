import { useEffect, useState } from 'react';
import {
  classifyPreviewKind,
  getCachedPreview,
  loadFilePreview,
  type PreviewResult,
} from '../../core/fs/previews';
import type { Node } from '../../types';
import { getFileIcon, IconVideo, IconFileText } from './Icons';

interface FilePreviewProps {
  node: Node;
  size?: 'card' | 'grid' | 'inspector';
}

export function FilePreview({ node, size = 'card' }: FilePreviewProps) {
  const [preview, setPreview] = useState<PreviewResult>(() => {
    const cached = getCachedPreview(node);
    return cached ?? { kind: classifyPreviewKind(node.ext, node.kind) };
  });

  useEffect(() => {
    let alive = true;
    const cached = getCachedPreview(node);
    if (cached) {
      setPreview(cached);
      return;
    }
    setPreview({ kind: classifyPreviewKind(node.ext, node.kind) });
    loadFilePreview(node)
      .then(res => {
        if (alive) setPreview(res);
      })
      .catch(() => {
        if (alive) setPreview({ kind: classifyPreviewKind(node.ext, node.kind) });
      });
    return () => { alive = false; };
  }, [node]);

  const iconSize = size === 'inspector' ? 40 : size === 'grid' ? 34 : 26;

  if (preview.kind === 'image' && preview.url) {
    return (
      <div className={`file-preview preview-${size} preview-has-media`}>
        <img src={preview.url} alt={node.name} loading="lazy" decoding="async" />
      </div>
    );
  }

  if (preview.kind === 'video') {
    return (
      <div className={`file-preview preview-${size} ${preview.url ? 'preview-has-media' : 'preview-video'}`}>
        {preview.url ? (
          <img src={preview.url} alt={node.name} loading="lazy" decoding="async" />
        ) : (
          <IconVideo size={iconSize} />
        )}
        <span className="preview-play-badge" aria-hidden="true">▶</span>
      </div>
    );
  }

  if (preview.kind === 'text' && preview.textSnippet) {
    return (
      <div className={`file-preview preview-${size} preview-text`}>
        <pre>{preview.textSnippet}</pre>
      </div>
    );
  }

  if (preview.kind === 'pdf') {
    return (
      <div className={`file-preview preview-${size} preview-pdf`}>
        <IconFileText size={iconSize} />
        <span className="preview-ext-pill">PDF</span>
      </div>
    );
  }

  return (
    <div className={`file-preview preview-${size} preview-fallback kind-${preview.kind}`}>
      {getFileIcon(node.ext, node.kind, iconSize)}
    </div>
  );
}
