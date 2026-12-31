import { useEffect, useState } from 'react';
import { useAppStore } from '../../core/store/state';
import type { InteractionMode } from '../../types';

export function resolveInteractionMode(
  override: InteractionMode,
  env?: { hasCoarsePointer?: boolean; maxTouchPoints?: number; viewportWidth?: number },
): 'touch' | 'desktop' {
  if (override === 'touch') return 'touch';
  if (override === 'desktop') return 'desktop';

  const hasCoarse = env?.hasCoarsePointer ?? (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false
  );
  const width = env?.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1024);
  if (hasCoarse || width < 768) {
    return 'touch';
  }
  return 'desktop';
}

export function useInteractionMode(): {
  mode: 'touch' | 'desktop';
  isTouch: boolean;
  isDesktop: boolean;
  override: InteractionMode;
} {
  const override = useAppStore(s => s.interactionMode);
  const [detected, setDetected] = useState<'touch' | 'desktop'>(() => resolveInteractionMode(override));

  useEffect(() => {
    setDetected(resolveInteractionMode(override));
    if (override !== 'auto' || typeof window === 'undefined') return;

    const update = () => setDetected(resolveInteractionMode('auto'));
    window.addEventListener('resize', update);
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    if (mq?.addEventListener) {
      mq.addEventListener('change', update);
    }
    return () => {
      window.removeEventListener('resize', update);
      if (mq?.removeEventListener) {
        mq.removeEventListener('change', update);
      }
    };
  }, [override]);

  const mode = override === 'auto' ? detected : override;
  return {
    mode,
    isTouch: mode === 'touch',
    isDesktop: mode === 'desktop',
    override,
  };
}
