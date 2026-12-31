/**
 * Reusable local-first file preview / thumbnail generator.
 * - Bounded LRU cache to prevent memory leaks.
 * - Reads only bounded slices for text previews (never loads huge files blindly).
 * - Video previews capture a single frame onto a small offscreen canvas without autoplay.
 * - Revokes object URLs automatically on cache eviction or explicit clear.
 * - Honest limitation: full PDF first-page rasterization is not supported without a heavy
 *   external dependency (e.g., pdfjs-dist); PDF files receive a clean typed card fallback.
 */
import { adapter } from './adapter';
import { useAppStore } from '../store/state';
import type { Node } from '../../types';

export type PreviewKind = 'image' | 'video' | 'text' | 'pdf' | 'audio' | 'archive' | 'other';

export interface PreviewResult {
  kind: PreviewKind;
  url?: string;
  textSnippet?: string;
  unavailableReason?: string;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'ogg', 'm4v']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac']);
const ARCHIVE_EXTS = new Set(['zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'bz2']);
const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'xml', 'yaml', 'yml', 'js', 'ts', 'jsx', 'tsx', 'css', 'html', 'log', 'ini']);

const MAX_CACHE_ENTRIES = 80;
const MAX_IMAGE_PREVIEW_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_PREVIEW_BYTES = 80 * 1024 * 1024;
const TEXT_SLICE_BYTES = 480;
const THUMB_MAX_DIM = 240;

const previewCache = new Map<string, PreviewResult>();
const inFlight = new Map<string, Promise<PreviewResult>>();

export function classifyPreviewKind(ext: string, nodeKind: 'file' | 'folder'): PreviewKind {
  if (nodeKind === 'folder') return 'other';
  const e = ext.toLowerCase();
  if (IMAGE_EXTS.has(e)) return 'image';
  if (VIDEO_EXTS.has(e)) return 'video';
  if (e === 'pdf') return 'pdf';
  if (AUDIO_EXTS.has(e)) return 'audio';
  if (ARCHIVE_EXTS.has(e)) return 'archive';
  if (TEXT_EXTS.has(e)) return 'text';
  return 'other';
}

function cacheKey(node: Node): string {
  return `${node.id}:${node.contentId ?? 'none'}:${node.modifiedAt}`;
}

function touchAndStore(key: string, result: PreviewResult): void {
  if (previewCache.has(key)) {
    previewCache.delete(key);
  }
  previewCache.set(key, result);
  const limit = useAppStore.getState().performanceMode === 'lite' ? 24 : MAX_CACHE_ENTRIES;
  while (previewCache.size > limit) {
    const oldestKey = previewCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = previewCache.get(oldestKey);
    if (evicted?.url && evicted.url.startsWith('blob:')) {
      try { URL.revokeObjectURL(evicted.url); } catch { /* ignore */ }
    }
    previewCache.delete(oldestKey);
  }
}

export function clearPreviewCache(): void {
  for (const val of previewCache.values()) {
    if (val.url && val.url.startsWith('blob:')) {
      try { URL.revokeObjectURL(val.url); } catch { /* ignore */ }
    }
  }
  previewCache.clear();
}

export function getCachedPreview(node: Node): PreviewResult | null {
  const key = cacheKey(node);
  const hit = previewCache.get(key);
  if (!hit) return null;
  previewCache.delete(key);
  previewCache.set(key, hit);
  return hit;
}

async function generateImageThumbnail(blob: Blob): Promise<string> {
  // For SVG or small images under 350 KB, direct object URL avoids canvas overhead
  if (blob.type === 'image/svg+xml' || blob.size < 350 * 1024) {
    return URL.createObjectURL(blob);
  }
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return URL.createObjectURL(blob);
  }
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, THUMB_MAX_DIM / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return URL.createObjectURL(blob);
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return URL.createObjectURL(blob);
  }
}

async function generateVideoThumbnail(blob: Blob): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  const objUrl = URL.createObjectURL(blob);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
      try { URL.revokeObjectURL(objUrl); } catch { /* ignore */ }
    };
    const finish = (val: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(val);
    };

    const timer = setTimeout(() => finish(undefined), 2500);

    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(0.5, Number.isFinite(video.duration) && video.duration > 0 ? video.duration * 0.1 : 0);
      } catch {
        finish(undefined);
      }
    };

    video.onseeked = () => {
      try {
        const w0 = video.videoWidth || 160;
        const h0 = video.videoHeight || 90;
        const scale = Math.min(1, THUMB_MAX_DIM / Math.max(w0, h0));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w0 * scale));
        canvas.height = Math.max(1, Math.round(h0 * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) { finish(undefined); return; }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        finish(undefined);
      }
    };

    video.onerror = () => finish(undefined);
    video.src = objUrl;
  });
}

async function computePreview(node: Node): Promise<PreviewResult> {
  const kind = classifyPreviewKind(node.ext, node.kind);
  if (kind === 'audio' || kind === 'archive' || kind === 'other') {
    return { kind };
  }
  if (kind === 'pdf') {
    return {
      kind: 'pdf',
      unavailableReason: 'PDF page rasterization requires an external PDF engine not bundled in R-FILES.',
    };
  }
  if (!node.contentId || node.origin !== 'imported') {
    return { kind, unavailableReason: 'No embedded file content available.' };
  }

  let blob: Blob | null | undefined;
  try {
    blob = await adapter.getContent(node.contentId);
  } catch {
    return { kind, unavailableReason: 'File content could not be read.' };
  }
  if (!blob) {
    return { kind, unavailableReason: 'File content is missing.' };
  }

  if (kind === 'image') {
    if (blob.size > MAX_IMAGE_PREVIEW_BYTES) {
      return { kind, unavailableReason: 'Image exceeds preview size limit.' };
    }
    const url = await generateImageThumbnail(blob);
    return { kind, url };
  }

  if (kind === 'video') {
    if (useAppStore.getState().performanceMode === 'lite') {
      return { kind, unavailableReason: 'Video frame previews paused in Lite mode.' };
    }
    if (blob.size > MAX_VIDEO_PREVIEW_BYTES) {
      return { kind, unavailableReason: 'Video exceeds preview size limit.' };
    }
    const url = await generateVideoThumbnail(blob);
    return url ? { kind, url } : { kind, unavailableReason: 'Could not decode video frame.' };
  }

  if (kind === 'text') {
    try {
      const text = await blob.slice(0, TEXT_SLICE_BYTES).text();
      return { kind, textSnippet: text.trim() };
    } catch {
      return { kind, unavailableReason: 'Could not read text preview.' };
    }
  }

  return { kind };
}

export async function loadFilePreview(node: Node): Promise<PreviewResult> {
  const key = cacheKey(node);
  const cached = getCachedPreview(node);
  if (cached) return cached;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const promise = computePreview(node)
    .then(res => {
      touchAndStore(key, res);
      return res;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}
