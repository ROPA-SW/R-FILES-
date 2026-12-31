import type { SpatialOrigin } from '../../types';

/**
 * Safely finds the DOM element matching a node ID without risking
 * CSS selector syntax errors if an ID contains special characters.
 */
export function findNodeElement(nodeId: string): HTMLElement | null {
  if (typeof document === 'undefined' || !nodeId) return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(nodeId)
      : nodeId.replace(/["\\]/g, '\\$&');
  try {
    return document.querySelector(`[data-node-id="${escaped}"]`) as HTMLElement | null;
  } catch {
    return null;
  }
}

/**
 * Captures a viewport-clamped SpatialOrigin bounding rect for FLIP transitions.
 */
export function captureSpatialOrigin(
  el: HTMLElement | null,
  kind: SpatialOrigin['kind'],
  nodeId?: string,
): SpatialOrigin | null {
  if (!el || typeof window === 'undefined') return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x = Math.max(-r.width, Math.min(r.left, vw));
  const y = Math.max(-r.height, Math.min(r.top, vh));
  return {
    x,
    y,
    width: Math.max(24, Math.min(r.width, vw)),
    height: Math.max(24, Math.min(r.height, vh)),
    kind,
    nodeId,
  };
}

export function captureNodeSpatialOrigin(
  nodeId: string,
  kind: 'folder' | 'details',
  fallbackEl?: HTMLElement | null,
): SpatialOrigin | null {
  const el = findNodeElement(nodeId) ?? fallbackEl ?? null;
  return captureSpatialOrigin(el, kind, nodeId);
}
