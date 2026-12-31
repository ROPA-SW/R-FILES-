/**
 * Lightweight Capacitor Android lifecycle & storage helpers.
 * Safe no-ops on standard web browsers so the web/PWA experience is preserved unchanged.
 */

interface CapacitorAppPlugin {
  addListener: (
    eventName: 'backButton',
    listener: (data: { canGoBack: boolean }) => void,
  ) => Promise<{ remove: () => Promise<void> }>;
  exitApp: () => Promise<void>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    App?: CapacitorAppPlugin;
  };
}

function getCapacitor(): CapacitorGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isNativePlatform(): boolean {
  const cap = getCapacitor();
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export function isNativeAndroid(): boolean {
  const cap = getCapacitor();
  return Boolean(
    isNativePlatform() &&
    typeof cap?.getPlatform === 'function' &&
    cap.getPlatform() === 'android',
  );
}

/**
 * Requests persistent browser/WebView storage so IndexedDB databases
 * (`rfiles` and `rfiles-vault`) are far less likely to be evicted under pressure.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/**
 * Hooks the Android hardware Back button when running inside Capacitor Android.
 * Returns a cleanup function.
 */
export function registerAndroidBackButton(onBack: () => boolean): () => void {
  const appPlugin = getCapacitor()?.Plugins?.App;
  if (!isNativeAndroid() || !appPlugin) {
    return () => {};
  }

  let handle: { remove: () => Promise<void> } | null = null;
  let disposed = false;

  void appPlugin
    .addListener('backButton', () => {
      const handled = onBack();
      if (!handled) {
        void appPlugin.exitApp();
      }
    })
    .then((listener) => {
      if (disposed) {
        void listener.remove();
      } else {
        handle = listener;
      }
    })
    .catch(() => {
      // Ignore listener failure on unsupported environments
    });

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}
