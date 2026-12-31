import { useEffect, useRef } from 'react';
import type { SpatialOrigin } from '../../types';
import { useAppStore } from '../../core/store/state';

/**
 * Lightweight Web Animations API FLIP surface transition.
 * Expands a temporary themed surface from the exact tapped element rect
 * to the target container rect (or contracts in reverse on back/close).
 * Respects prefers-reduced-motion and Lite mode, clamps off-screen origins,
 * and cleans up cleanly on interruption/cancel.
 */
interface SpatialTransitionLayerProps {
  origin: SpatialOrigin | null;
  direction?: 'expand' | 'contract';
  triggerKey: string | number | null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function SpatialTransitionLayer({
  origin,
  direction = 'expand',
  triggerKey,
}: SpatialTransitionLayerProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const activeAnimRef = useRef<Animation | null>(null);
  const performanceMode = useAppStore(s => s.performanceMode);

  useEffect(() => {
    const el = layerRef.current;
    if (activeAnimRef.current) {
      try { activeAnimRef.current.cancel(); } catch { /* ignore */ }
      activeAnimRef.current = null;
    }
    if (!el) return;
    if (!origin || triggerKey === null) {
      el.style.display = 'none';
      return;
    }
    if (prefersReducedMotion() || performanceMode === 'lite') {
      el.style.display = 'none';
      return;
    }
    if (typeof el.animate !== 'function') {
      el.style.display = 'none';
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (vw === 0 || vh === 0) return;

    // Target rect for the expanding/contracting surface
    const isDetails = origin.kind === 'details';
    const isDrawer = origin.kind === 'drawer';
    const targetW = isDetails ? Math.min(340, vw) : isDrawer ? Math.min(264, vw) : vw;
    const targetH = vh;
    const targetLeft = isDetails ? Math.max(0, vw - targetW) : 0;
    const targetTop = 0;

    // Clamp origin rect safely to avoid wild off-screen transforms when scrolled/resized
    const clampedW = Math.max(24, Math.min(origin.width, vw));
    const clampedH = Math.max(24, Math.min(origin.height, vh));
    const clampedX = Math.max(-clampedW * 0.5, Math.min(origin.x, vw - clampedW * 0.5));
    const clampedY = Math.max(-clampedH * 0.5, Math.min(origin.y, vh - clampedH * 0.5));

    const scaleX = Math.max(0.08, clampedW / Math.max(1, targetW));
    const scaleY = Math.max(0.08, clampedH / Math.max(1, targetH));
    const dx = clampedX - targetLeft;
    const dy = clampedY - targetTop;

    const fromTransform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;
    const toTransform = 'translate(0px, 0px) scale(1, 1)';

    el.style.left = `${targetLeft}px`;
    el.style.top = `${targetTop}px`;
    el.style.width = `${targetW}px`;
    el.style.height = `${targetH}px`;
    el.style.display = 'block';

    const duration = isDetails ? 220 : 250;
    const keyframes: Keyframe[] =
      direction === 'expand'
        ? [
            { transform: fromTransform, opacity: 0.88, borderRadius: '18px' },
            { transform: toTransform, opacity: 0.12, borderRadius: '0px' },
          ]
        : [
            { transform: toTransform, opacity: 0.34, borderRadius: '0px' },
            { transform: fromTransform, opacity: 0, borderRadius: '18px' },
          ];

    const anim = el.animate(keyframes, {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    });
    activeAnimRef.current = anim;

    const hide = () => {
      if (activeAnimRef.current === anim) {
        activeAnimRef.current = null;
      }
      if (layerRef.current) {
        layerRef.current.style.display = 'none';
      }
    };

    anim.onfinish = hide;
    anim.oncancel = hide;

    return () => {
      try { anim.cancel(); } catch { /* ignore */ }
      if (activeAnimRef.current === anim) activeAnimRef.current = null;
      if (layerRef.current) layerRef.current.style.display = 'none';
    };
  }, [origin, direction, triggerKey, performanceMode]);

  return (
    <div
      ref={layerRef}
      className="spatial-flip-layer"
      aria-hidden="true"
    />
  );
}
