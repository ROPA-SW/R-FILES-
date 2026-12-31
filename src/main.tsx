import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { isNativePlatform } from './ui/utils/android';
import './styles/theme.css';
import './styles/global.css';
import './styles/components.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Service worker registration — production only
if (import.meta.env.PROD && !isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('R-Files offline support could not start.', error);
    });
  });
}
