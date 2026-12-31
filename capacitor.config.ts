import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ropa.rfiles',
  appName: 'R-FILES',
  webDir: 'dist',
  server: {
    // Use https scheme so Web Crypto (Safe Folder), IndexedDB, and navigator.storage
    // run inside a secure context inside Android WebView.
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0c0e12',
    webContentsDebuggingEnabled: false,
  },
};

export default config;
